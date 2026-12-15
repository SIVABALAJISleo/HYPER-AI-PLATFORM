import { eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { getDb, isDatabaseConfigured } from "@/db";
import { ensureEnterpriseSchema } from "@/db/ensure-enterprise";
import { workspaces } from "@/db/schema";
import { extractClientIp } from "@/lib/audit";
import {
  issueSsoSessionResponse,
  SSO_STATE_COOKIE,
  verifySamlXmlAssertion,
  verifySsoStateCookie,
} from "@/lib/sso-session";

export const dynamic = "force-dynamic";

async function handleSamlAcs(req: NextRequest) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ ok: false, error: "Database not configured." }, { status: 503 });
  }
  await ensureEnterpriseSchema();

  let samlResponse = req.nextUrl.searchParams.get("SAMLResponse") || "";
  let relayState = req.nextUrl.searchParams.get("RelayState") || "";

  if (req.method === "POST") {
    const contentType = req.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      const json = (await req.json().catch(() => null)) as { SAMLResponse?: string; RelayState?: string } | null;
      samlResponse = json?.SAMLResponse || "";
      relayState = json?.RelayState || "";
    } else {
      const formText = await req.text();
      const params = new URLSearchParams(formText);
      samlResponse = params.get("SAMLResponse") || "";
      relayState = params.get("RelayState") || "";
    }
  }

  if (!samlResponse) {
    return NextResponse.json({ ok: false, error: "Missing SAMLResponse parameter." }, { status: 400 });
  }

  const stateCookie = verifySsoStateCookie(req.cookies.get(SSO_STATE_COOKIE)?.value);
  const workspaceId = (stateCookie?.workspaceId || relayState || "").trim();
  if (!workspaceId) {
    return NextResponse.json({ ok: false, error: "Missing workspace RelayState / SSO state cookie." }, { status: 400 });
  }

  const [ws] = await getDb()
    .select({
      id: workspaces.id,
      ssoEnabled: workspaces.ssoEnabled,
      ssoDomain: workspaces.ssoDomain,
      ssoEntityId: workspaces.ssoEntityId,
      ssoCertificatePem: workspaces.ssoCertificatePem,
    })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .limit(1);

  if (!ws || !ws.ssoEnabled) {
    return NextResponse.json({ ok: false, error: "SAML SSO is not enabled for this workspace." }, { status: 403 });
  }

  const parsed = verifySamlXmlAssertion({
    samlResponseBase64: samlResponse,
    certificatePem: ws.ssoCertificatePem,
    expectedIssuer: ws.ssoEntityId,
    expectedDomain: ws.ssoDomain,
  });

  if (parsed.ok === false) {
    return NextResponse.json({ ok: false, error: parsed.error }, { status: 401 });
  }

  if (stateCookie?.requestId && parsed.inResponseTo && parsed.inResponseTo !== stateCookie.requestId) {
    return NextResponse.json({ ok: false, error: "SAML InResponseTo does not match active SSO request." }, { status: 401 });
  }

  const wantsJson = (req.headers.get("accept") || "").includes("application/json");
  const { response } = await issueSsoSessionResponse({
    workspaceId: ws.id,
    email: parsed.email,
    name: parsed.name,
    groups: parsed.groups,
    protocol: "saml",
    ipAddress: extractClientIp(req),
    userAgent: req.headers.get("user-agent"),
    redirectTo: `${req.nextUrl.origin}/`,
    asJson: wantsJson,
    details: { signatureVerified: parsed.signatureVerified, issuer: parsed.issuer },
  });

  return response;
}

export const POST = handleSamlAcs;
export const GET = handleSamlAcs;
