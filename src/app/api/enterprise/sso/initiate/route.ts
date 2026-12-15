import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { getDb, isDatabaseConfigured } from "@/db";
import { ensureEnterpriseSchema } from "@/db/ensure-enterprise";
import { workspaces } from "@/db/schema";
import { publicUrlRejectionReason } from "@/lib/safe-url";
import { computePkceChallenge, signSsoStateCookie, SSO_STATE_COOKIE } from "@/lib/sso-session";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ ok: false, error: "Database is not configured." }, { status: 503 });
  }
  await ensureEnterpriseSchema();

  const body = (await req.json().catch(() => null)) as { email?: string } | null;
  const email = body?.email?.trim().toLowerCase() || "";
  const atIdx = email.lastIndexOf("@");
  if (atIdx <= 0) {
    return NextResponse.json({ ok: false, error: "Enter a valid corporate email address." }, { status: 400 });
  }
  const domain = email.slice(atIdx + 1);

  const db = getDb();
  const matches = await db
    .select()
    .from(workspaces)
    .where(eq(workspaces.ssoDomain, domain));
  const ws = matches.find((w) => w.ssoEnabled);

  if (!ws) {
    return NextResponse.json(
      { ok: false, error: `No Enterprise SSO identity provider is configured for "${domain}".` },
      { status: 404 }
    );
  }

  const requestId = `_${crypto.randomBytes(12).toString("hex")}`;

  // ── OIDC Authorization Code + PKCE Flow ─────────────────────────────────
  if (ws.ssoProtocol === "oidc") {
    let authUrl = ws.oidcAuthUrl?.trim() || "";
    if (!authUrl && ws.oidcIssuerUrl) {
      const discUrl = `${ws.oidcIssuerUrl.replace(/\/+$/, "")}/.well-known/openid-configuration`;
      const discReject = await publicUrlRejectionReason(discUrl);
      if (!discReject) {
        const discRes = await fetch(discUrl, { signal: AbortSignal.timeout(8_000) }).catch(() => null);
        const disc = (await discRes?.json().catch(() => null)) as { authorization_endpoint?: string } | null;
        if (disc?.authorization_endpoint) authUrl = disc.authorization_endpoint;
      }
    }
    if (!authUrl || !ws.oidcClientId) {
      return NextResponse.json(
        { ok: false, error: "OIDC clientId or authorization endpoint is not configured." },
        { status: 400 }
      );
    }

    let targetUrl: URL;
    try {
      targetUrl = new URL(authUrl);
      if (targetUrl.protocol !== "https:") throw new Error("HTTPS required");
    } catch {
      return NextResponse.json({ ok: false, error: "Configured OIDC authorization URL is invalid." }, { status: 400 });
    }

    const codeVerifier = crypto.randomBytes(32).toString("base64url");
    const codeChallenge = computePkceChallenge(codeVerifier);
    const redirectUri = `${req.nextUrl.origin}/api/auth/callback/oidc`;

    targetUrl.searchParams.set("response_type", "code");
    targetUrl.searchParams.set("client_id", ws.oidcClientId);
    targetUrl.searchParams.set("redirect_uri", redirectUri);
    targetUrl.searchParams.set("scope", ws.oidcScopes || "openid profile email groups");
    targetUrl.searchParams.set("state", requestId);
    targetUrl.searchParams.set("code_challenge", codeChallenge);
    targetUrl.searchParams.set("code_challenge_method", "S256");
    targetUrl.searchParams.set("login_hint", email);

    const stateVal = signSsoStateCookie({
      workspaceId: ws.id,
      protocol: "oidc",
      requestId,
      domain,
      codeVerifier,
      exp: Date.now() + 10 * 60_000,
    });

    const res = NextResponse.json({
      ok: true,
      data: {
        workspaceName: ws.name,
        protocol: "oidc",
        redirectUrl: targetUrl.toString(),
      },
    });
    res.cookies.set(SSO_STATE_COOKIE, stateVal, {
      httpOnly: true,
      sameSite: "lax",
      secure: req.nextUrl.protocol === "https:",
      maxAge: 600,
      path: "/",
    });
    return res;
  }

  // ── SAML 2.0 AuthnRequest Flow ──────────────────────────────────────────
  if (!ws.ssoSsoUrl) {
    return NextResponse.json(
      { ok: false, error: `No SAML 2.0 SSO endpoint configured for "${domain}".` },
      { status: 404 }
    );
  }

  let targetUrl: URL;
  try {
    targetUrl = new URL(ws.ssoSsoUrl);
    if (targetUrl.protocol !== "https:") {
      throw new Error("Insecure IdP URL");
    }
  } catch {
    return NextResponse.json({ ok: false, error: "Configured IdP SSO URL is invalid." }, { status: 400 });
  }

  const issuer = ws.ssoEntityId || `${req.nextUrl.origin}/api/auth`;
  const acsUrl = `${req.nextUrl.origin}/api/auth/callback/saml2`;
  const samlXml = `<samlp:AuthnRequest xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" ID="${requestId}" Version="2.0" IssueInstant="${new Date().toISOString()}" AssertionConsumerServiceURL="${acsUrl}"><saml:Issuer xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion">${issuer}</saml:Issuer></samlp:AuthnRequest>`;
  const encodedRequest = Buffer.from(samlXml, "utf8").toString("base64");

  targetUrl.searchParams.set("SAMLRequest", encodedRequest);
  targetUrl.searchParams.set("RelayState", ws.id);

  const stateVal = signSsoStateCookie({
    workspaceId: ws.id,
    protocol: "saml",
    requestId,
    domain,
    exp: Date.now() + 10 * 60_000,
  });

  const res = NextResponse.json({
    ok: true,
    data: {
      workspaceName: ws.name,
      protocol: "saml",
      redirectUrl: targetUrl.toString(),
    },
  });
  res.cookies.set(SSO_STATE_COOKIE, stateVal, {
    httpOnly: true,
    sameSite: "lax",
    secure: req.nextUrl.protocol === "https:",
    maxAge: 600,
    path: "/",
  });
  return res;
}
