import crypto from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { makeSignature } from "better-auth/crypto";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { scimGroupRoleMappings, session as sessionTable, user as userTable, workspaceMembers } from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import { getAuth } from "@/lib/auth";
import { grantInitialFreeCredits } from "@/lib/credits";

export const SSO_STATE_COOKIE = "hyper_sso_state";

export interface SsoStatePayload {
  workspaceId: string;
  protocol: "saml" | "oidc";
  requestId: string;
  domain: string;
  codeVerifier?: string;
  exp: number;
}

const ROLE_WEIGHT: Record<string, number> = {
  viewer: 1,
  editor: 2,
  admin: 3,
  owner: 4,
};

function signingSecret(): string {
  return (process.env.BETTER_AUTH_SECRET || "hyper-sso-ephemeral-secret").trim();
}

export function signSsoStateCookie(payload: SsoStatePayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", signingSecret()).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifySsoStateCookie(raw: string | null | undefined): SsoStatePayload | null {
  if (!raw) return null;
  const parts = raw.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = crypto.createHmac("sha256", signingSecret()).update(encoded).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const decoded = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as SsoStatePayload;
    if (!decoded.exp || decoded.exp < Date.now()) return null;
    return decoded;
  } catch {
    return null;
  }
}

export function computePkceChallenge(verifier: string): string {
  return crypto.createHash("sha256").update(verifier, "utf8").digest("base64url");
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

export function normalizeCertificatePem(pem: string): string {
  const trimmed = pem.trim();
  if (trimmed.includes("BEGIN CERTIFICATE")) return trimmed;
  const body = trimmed.replace(/\s+/g, "").match(/.{1,64}/g)?.join("\n") || trimmed;
  return `-----BEGIN CERTIFICATE-----\n${body}\n-----END CERTIFICATE-----`;
}

export interface ParsedSamlAssertion {
  ok: true;
  email: string;
  name: string;
  issuer: string | null;
  inResponseTo: string | null;
  groups: string[];
  signatureVerified: boolean;
}

/**
 * Parses and validates a SAML 2.0 XML Response, checking Conditions timestamps,
 * Issuer, domain boundary, and cryptographic XMLDSig RSA signature against `certificatePem`.
 */
export function verifySamlXmlAssertion(params: {
  samlResponseBase64: string;
  certificatePem?: string | null;
  expectedIssuer?: string | null;
  expectedDomain?: string | null;
  nowMs?: number;
}): ParsedSamlAssertion | { ok: false; error: string } {
  let xml = "";
  try {
    xml = Buffer.from(params.samlResponseBase64, "base64").toString("utf8");
  } catch {
    return { ok: false, error: "Invalid base64 SAMLResponse payload." };
  }
  if (!xml.includes("Assertion") || !xml.includes("NameID")) {
    return { ok: false, error: "Malformed SAML 2.0 response XML (missing Assertion/NameID)." };
  }

  // Validate SAML status if present
  const statusMatch = /<(?:[a-z0-9]+:)?StatusCode[^>]*Value="([^"]+)"/i.exec(xml);
  if (statusMatch && !statusMatch[1].endsWith(":Success")) {
    return { ok: false, error: `IdP returned non-success SAML status: ${statusMatch[1]}` };
  }

  // Validate Conditions timestamps (allow +/- 120s clock skew)
  const now = params.nowMs ?? Date.now();
  const condMatch = /<(?:[a-z0-9]+:)?Conditions\b([^>]*)>/i.exec(xml);
  if (condMatch) {
    const attrs = condMatch[1];
    const notBefore = /NotBefore="([^"]+)"/i.exec(attrs)?.[1];
    const notOnOrAfter = /NotOnOrAfter="([^"]+)"/i.exec(attrs)?.[1];
    if (notBefore) {
      const nb = Date.parse(notBefore);
      if (Number.isFinite(nb) && now + 120_000 < nb) {
        return { ok: false, error: "SAML assertion is not valid yet (NotBefore)." };
      }
    }
    if (notOnOrAfter) {
      const noa = Date.parse(notOnOrAfter);
      if (Number.isFinite(noa) && now - 120_000 >= noa) {
        return { ok: false, error: "SAML assertion has expired (NotOnOrAfter)." };
      }
    }
  }

  // Extract Issuer & InResponseTo
  const issuerMatch = /<(?:[a-z0-9]+:)?Issuer[^>]*>([^<]+)<\/(?:[a-z0-9]+:)?Issuer>/i.exec(xml);
  const issuer = issuerMatch ? decodeXmlEntities(issuerMatch[1].trim()) : null;
  if (params.expectedIssuer && issuer && issuer !== params.expectedIssuer.trim()) {
    return { ok: false, error: `SAML Issuer mismatch (got ${issuer}).` };
  }
  const inResponseTo = /InResponseTo="([^"]+)"/i.exec(xml)?.[1] ?? null;

  // Verify cryptographic signature when IdP X.509 certificate is configured
  let signatureVerified = false;
  if (params.certificatePem && params.certificatePem.trim()) {
    const sigInfoMatch = /<((?:[a-z0-9]+:)?SignedInfo)\b([^>]*)>[\s\S]*?<\/\1>/i.exec(xml);
    const sigValMatch = /<(?:[a-z0-9]+:)?SignatureValue[^>]*>([\s\S]*?)<\/(?:[a-z0-9]+:)?SignatureValue>/i.exec(xml);
    if (!sigInfoMatch || !sigValMatch) {
      return { ok: false, error: "Missing XMLDSig Signature/SignedInfo required by configured IdP certificate." };
    }
    const algUri = /<(?:[a-z0-9]+:)?SignatureMethod[^>]*Algorithm="([^"]+)"/i.exec(sigInfoMatch[0])?.[1] || "";
    const verifyAlg = algUri.includes("rsa-sha1") ? "RSA-SHA1" : "RSA-SHA256";
    const sigBytes = Buffer.from(sigValMatch[1].replace(/\s+/g, ""), "base64");
    const cert = normalizeCertificatePem(params.certificatePem);

    const signedInfoRaw = sigInfoMatch[0];
    const tagName = sigInfoMatch[1];
    const withDsNs = signedInfoRaw.includes("xmlns")
      ? signedInfoRaw
      : signedInfoRaw.replace(
          new RegExp(`^<${tagName}\\b`),
          `<${tagName} xmlns="http://www.w3.org/2000/09/xmldsig#"`
        );
    const withPrefixedDsNs = signedInfoRaw.includes("xmlns:ds")
      ? signedInfoRaw
      : signedInfoRaw.replace(
          new RegExp(`^<${tagName}\\b`),
          `<${tagName} xmlns:ds="http://www.w3.org/2000/09/xmldsig#"`
        );

    const candidates = [signedInfoRaw, withDsNs, withPrefixedDsNs];
    let matched = false;
    for (const candidate of candidates) {
      try {
        const verifier = crypto.createVerify(verifyAlg);
        verifier.update(candidate, "utf8");
        verifier.end();
        if (verifier.verify(cert, sigBytes)) {
          matched = true;
          break;
        }
      } catch {
        // Try next canonical namespace candidate
      }
    }
    if (!matched) {
      return { ok: false, error: "SAML XML signature verification failed against workspace X.509 certificate." };
    }
    signatureVerified = true;
  }

  // Extract NameID & attributes
  const nameIdMatch = /<(?:[a-z0-9]+:)?NameID[^>]*>([^<]+)<\/(?:[a-z0-9]+:)?NameID>/i.exec(xml);
  const nameId = nameIdMatch ? decodeXmlEntities(nameIdMatch[1].trim()).toLowerCase() : "";

  const attrMatches = [
    ...xml.matchAll(
      /<(?:[a-z0-9]+:)?Attribute\b[^>]*Name="([^"]+)"[^>]*>([\s\S]*?)<\/(?:[a-z0-9]+:)?Attribute>/gi
    ),
  ];
  let emailAttr = "";
  let nameAttr = "";
  const groups: string[] = [];

  for (const m of attrMatches) {
    const attrName = m[1].toLowerCase();
    const vals = [
      ...m[2].matchAll(/<(?:[a-z0-9]+:)?AttributeValue[^>]*>([^<]+)<\/(?:[a-z0-9]+:)?AttributeValue>/gi),
    ].map((v) => decodeXmlEntities(v[1].trim()));
    if ((attrName === "email" || attrName.endsWith("/emailaddress")) && vals[0]) {
      emailAttr = vals[0].toLowerCase();
    } else if ((attrName === "name" || attrName === "displayname" || attrName.endsWith("/name")) && vals[0]) {
      nameAttr = vals[0];
    } else if (attrName === "groups" || attrName === "roles" || attrName.endsWith("/role") || attrName.endsWith("/groups")) {
      groups.push(...vals.filter(Boolean));
    }
  }

  const email = (emailAttr || nameId).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: "SAML assertion did not contain a valid email NameID/Attribute." };
  }

  if (params.expectedDomain) {
    const expectedDom = params.expectedDomain.trim().toLowerCase();
    if (!email.endsWith(`@${expectedDom}`)) {
      return { ok: false, error: `Email "${email}" does not match configured corporate SSO domain "${expectedDom}".` };
    }
  }

  return {
    ok: true,
    email,
    name: nameAttr || email.split("@")[0] || "Enterprise User",
    issuer,
    inResponseTo,
    groups,
    signatureVerified,
  };
}

export async function resolveWorkspaceRoleFromGroups(
  workspaceId: string,
  groups: string[],
  fallbackRole: "admin" | "editor" | "viewer" = "editor"
): Promise<"admin" | "editor" | "viewer"> {
  if (!groups.length) return fallbackRole;
  const db = getDb();
  const normalized = groups.map((g) => g.trim()).filter(Boolean);
  const mappings = await db
    .select()
    .from(scimGroupRoleMappings)
    .where(
      and(
        eq(scimGroupRoleMappings.workspaceId, workspaceId),
        inArray(scimGroupRoleMappings.displayName, normalized)
      )
    );

  let best: "admin" | "editor" | "viewer" = fallbackRole;
  let bestWeight = 0;
  for (const m of mappings) {
    const role = m.mappedRole === "admin" || m.mappedRole === "viewer" ? m.mappedRole : "editor";
    if ((ROLE_WEIGHT[role] ?? 2) > bestWeight) {
      bestWeight = ROLE_WEIGHT[role] ?? 2;
      best = role;
    }
  }
  // If no explicit mapping matched yet, check common suffix conventions on incoming group names
  if (bestWeight === 0) {
    for (const g of normalized) {
      const low = g.toLowerCase();
      if (low.includes("admin") || low.includes("owner")) return "admin";
    }
  }
  return best;
}

/**
 * Provisions/updates the corporate SSO user & workspace role in Postgres, records the audit trail,
 * and mints a genuine signed Better Auth session cookie on the returned response.
 */
export async function issueSsoSessionResponse(params: {
  workspaceId: string;
  email: string;
  name: string;
  groups: string[];
  protocol: "saml" | "oidc";
  ipAddress: string;
  userAgent: string | null;
  redirectTo: string;
  asJson?: boolean;
  details?: Record<string, unknown>;
}): Promise<{ response: NextResponse; userId: string; sessionToken: string; cookieName: string; role: string }> {
  const db = getDb();
  const normalizedEmail = params.email.trim().toLowerCase();

  let [dbUser] = await db.select().from(userTable).where(eq(userTable.email, normalizedEmail)).limit(1);
  if (!dbUser) {
    const newId = crypto.randomUUID();
    [dbUser] = await db
      .insert(userTable)
      .values({
        id: newId,
        name: params.name.trim().slice(0, 80) || normalizedEmail.split("@")[0] || "Enterprise User",
        email: normalizedEmail,
        emailVerified: true,
        role: "user",
        banned: false,
      })
      .returning();
    await grantInitialFreeCredits(newId, params.ipAddress).catch(() => {});
  } else if (!dbUser.emailVerified) {
    await db
      .update(userTable)
      .set({ emailVerified: true, updatedAt: new Date() })
      .where(eq(userTable.id, dbUser.id));
  }

  const mappedRole = await resolveWorkspaceRoleFromGroups(params.workspaceId, params.groups, "editor");
  await db
    .insert(workspaceMembers)
    .values({
      workspaceId: params.workspaceId,
      userId: dbUser.id,
      role: mappedRole,
    })
    .onConflictDoUpdate({
      target: [workspaceMembers.workspaceId, workspaceMembers.userId],
      set: { role: mappedRole },
    });

  const sessionId = crypto.randomUUID();
  const sessionToken = crypto.randomBytes(24).toString("base64url");
  const authCtx = await getAuth().$context;
  const expiresInSec = authCtx.sessionConfig.expiresIn || 60 * 60 * 24 * 7;
  const expiresAt = new Date(Date.now() + expiresInSec * 1000);

  await db.insert(sessionTable).values({
    id: sessionId,
    token: sessionToken,
    userId: dbUser.id,
    expiresAt,
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
  });

  const sig = await makeSignature(sessionToken, authCtx.secret);
  const signedCookieValue = `${sessionToken}.${sig}`;
  const cookieConfig = authCtx.authCookies.sessionToken;

  await recordAuditLog({
    actorUserId: dbUser.id,
    targetUserId: dbUser.id,
    action: params.protocol === "saml" ? "enterprise.sso_saml_login" : "enterprise.sso_oidc_login",
    resourceType: "workspace",
    resourceId: params.workspaceId,
    ipAddress: params.ipAddress,
    details: {
      workspaceId: params.workspaceId,
      protocol: params.protocol,
      email: normalizedEmail,
      mappedRole,
      groups: params.groups,
      ...(params.details || {}),
    },
  });

  const res = params.asJson
    ? NextResponse.json({
        ok: true,
        data: {
          userId: dbUser.id,
          email: normalizedEmail,
          workspaceId: params.workspaceId,
          role: mappedRole,
          protocol: params.protocol,
        },
      })
    : NextResponse.redirect(new URL(params.redirectTo, params.redirectTo.startsWith("http") ? undefined : "http://localhost"));

  const rawSameSite =
    typeof cookieConfig.attributes.sameSite === "string"
      ? (cookieConfig.attributes.sameSite.toLowerCase() as "lax" | "strict" | "none")
      : cookieConfig.attributes.sameSite;
  res.cookies.set(cookieConfig.name, signedCookieValue, {
    httpOnly: cookieConfig.attributes.httpOnly ?? true,
    secure: cookieConfig.attributes.secure,
    path: cookieConfig.attributes.path ?? "/",
    domain: cookieConfig.attributes.domain,
    sameSite: rawSameSite,
    maxAge: expiresInSec,
  });
  res.cookies.delete(SSO_STATE_COOKIE);

  return {
    response: res,
    userId: dbUser.id,
    sessionToken,
    cookieName: cookieConfig.name,
    role: mappedRole,
  };
}
