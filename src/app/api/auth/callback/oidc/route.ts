import { eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { getDb, isDatabaseConfigured } from "@/db";
import { ensureEnterpriseSchema } from "@/db/ensure-enterprise";
import { workspaces } from "@/db/schema";
import { extractClientIp } from "@/lib/audit";
import { decryptEnvelopeSecret } from "@/lib/enterprise-kms";
import { publicUrlRejectionReason } from "@/lib/safe-url";
import { issueSsoSessionResponse, SSO_STATE_COOKIE, verifySsoStateCookie } from "@/lib/sso-session";

export const dynamic = "force-dynamic";

function decodeJwtPayload(jwt: string): Record<string, unknown> | null {
  const parts = jwt.split(".");
  if (parts.length !== 3) return null;
  try {
    return JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function GET(req: NextRequest) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ ok: false, error: "Database not configured." }, { status: 503 });
  }
  await ensureEnterpriseSchema();

  const errorParam = req.nextUrl.searchParams.get("error");
  if (errorParam) {
    return NextResponse.json(
      { ok: false, error: `OIDC provider error: ${errorParam}` },
      { status: 401 }
    );
  }

  const code = req.nextUrl.searchParams.get("code")?.trim() || "";
  const returnedState = req.nextUrl.searchParams.get("state")?.trim() || "";
  const stateCookie = verifySsoStateCookie(req.cookies.get(SSO_STATE_COOKIE)?.value);

  if (!code || !stateCookie || stateCookie.protocol !== "oidc" || stateCookie.requestId !== returnedState) {
    return NextResponse.json(
      { ok: false, error: "Invalid or expired OIDC state / authorization code." },
      { status: 401 }
    );
  }

  const [ws] = await getDb()
    .select()
    .from(workspaces)
    .where(eq(workspaces.id, stateCookie.workspaceId))
    .limit(1);

  if (!ws || !ws.ssoEnabled || ws.ssoProtocol !== "oidc" || !ws.oidcClientId) {
    return NextResponse.json({ ok: false, error: "OIDC SSO is not enabled on this workspace." }, { status: 403 });
  }

  // Resolve token & userinfo endpoints (explicit config or OIDC well-known discovery)
  let tokenUrl = ws.oidcTokenUrl?.trim() || "";
  let userInfoUrl = ws.oidcUserInfoUrl?.trim() || "";
  if ((!tokenUrl || !userInfoUrl) && ws.oidcIssuerUrl) {
    const discUrl = `${ws.oidcIssuerUrl.replace(/\/+$/, "")}/.well-known/openid-configuration`;
    const discReject = await publicUrlRejectionReason(discUrl);
    if (!discReject) {
      const discRes = await fetch(discUrl, { signal: AbortSignal.timeout(8_000) }).catch(() => null);
      const disc = (await discRes?.json().catch(() => null)) as {
        token_endpoint?: string;
        userinfo_endpoint?: string;
      } | null;
      if (!tokenUrl && disc?.token_endpoint) tokenUrl = disc.token_endpoint;
      if (!userInfoUrl && disc?.userinfo_endpoint) userInfoUrl = disc.userinfo_endpoint;
    }
  }

  if (!tokenUrl) {
    return NextResponse.json({ ok: false, error: "Missing OIDC token endpoint URL." }, { status: 400 });
  }

  const tokenReject = await publicUrlRejectionReason(tokenUrl);
  if (tokenReject) {
    return NextResponse.json({ ok: false, error: `Blocked OIDC token endpoint: ${tokenReject}` }, { status: 400 });
  }

  const clientSecret = decryptEnvelopeSecret(ws.oidcClientSecretEnc, `ws:${ws.id}:oidc`);
  const redirectUri = `${req.nextUrl.origin}/api/auth/callback/oidc`;
  const form = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
    client_id: ws.oidcClientId,
    ...(clientSecret ? { client_secret: clientSecret } : {}),
    ...(stateCookie.codeVerifier ? { code_verifier: stateCookie.codeVerifier } : {}),
  });

  const tokenRes = await fetch(tokenUrl, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: form.toString(),
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);

  if (!tokenRes || !tokenRes.ok) {
    return NextResponse.json({ ok: false, error: "OIDC token exchange failed." }, { status: 401 });
  }

  const tokenJson = (await tokenRes.json().catch(() => null)) as {
    access_token?: string;
    id_token?: string;
  } | null;

  let claims: Record<string, unknown> = tokenJson?.id_token ? decodeJwtPayload(tokenJson.id_token) ?? {} : {};

  if (tokenJson?.access_token && userInfoUrl) {
    const uiReject = await publicUrlRejectionReason(userInfoUrl);
    if (!uiReject) {
      const uiRes = await fetch(userInfoUrl, {
        headers: { authorization: `Bearer ${tokenJson.access_token}` },
        redirect: "error",
        signal: AbortSignal.timeout(8_000),
      }).catch(() => null);
      if (uiRes?.ok) {
        const uiJson = (await uiRes.json().catch(() => null)) as Record<string, unknown> | null;
        if (uiJson) claims = { ...claims, ...uiJson };
      }
    }
  }

  // Validate issuer & expiry if present on ID token
  if (ws.oidcIssuerUrl && typeof claims.iss === "string") {
    if (claims.iss.replace(/\/+$/, "") !== ws.oidcIssuerUrl.trim().replace(/\/+$/, "")) {
      return NextResponse.json({ ok: false, error: "OIDC token issuer mismatch." }, { status: 401 });
    }
  }
  if (typeof claims.exp === "number" && claims.exp * 1000 + 60_000 < Date.now()) {
    return NextResponse.json({ ok: false, error: "OIDC ID token has expired." }, { status: 401 });
  }

  const email = typeof claims.email === "string" ? claims.email.trim().toLowerCase() : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ ok: false, error: "OIDC claims omitted verified email." }, { status: 401 });
  }
  if (ws.ssoDomain && !email.endsWith(`@${ws.ssoDomain.toLowerCase()}`)) {
    return NextResponse.json({ ok: false, error: `Email "${email}" outside domain "${ws.ssoDomain}".` }, { status: 401 });
  }

  const name =
    (typeof claims.name === "string" && claims.name.trim()) ||
    (typeof claims.preferred_username === "string" && claims.preferred_username.trim()) ||
    email.split("@")[0];
  const groups = Array.isArray(claims.groups)
    ? claims.groups.filter((g): g is string => typeof g === "string")
    : [];

  const wantsJson = (req.headers.get("accept") || "").includes("application/json");
  const { response } = await issueSsoSessionResponse({
    workspaceId: ws.id,
    email,
    name,
    groups,
    protocol: "oidc",
    ipAddress: extractClientIp(req),
    userAgent: req.headers.get("user-agent"),
    redirectTo: `${req.nextUrl.origin}/`,
    asJson: wantsJson,
    details: { issuer: ws.oidcIssuerUrl ?? claims.iss ?? null },
  });

  return response;
}
