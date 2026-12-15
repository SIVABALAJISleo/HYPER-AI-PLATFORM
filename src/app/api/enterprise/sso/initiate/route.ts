import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { getDb, isDatabaseConfigured } from "@/db";
import { ensureEnterpriseSchema } from "@/db/ensure-enterprise";
import { workspaces } from "@/db/schema";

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

  const [ws] = await getDb()
    .select({
      id: workspaces.id,
      name: workspaces.name,
      ssoDomain: workspaces.ssoDomain,
      ssoEntityId: workspaces.ssoEntityId,
      ssoSsoUrl: workspaces.ssoSsoUrl,
    })
    .from(workspaces)
    .where(and(eq(workspaces.ssoEnabled, true), eq(workspaces.ssoDomain, domain)))
    .limit(1);

  if (!ws || !ws.ssoSsoUrl) {
    return NextResponse.json(
      { ok: false, error: `No SAML SSO identity provider is configured for "${domain}".` },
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

  const requestId = `_${crypto.randomBytes(12).toString("hex")}`;
  const issuer = ws.ssoEntityId || `${req.nextUrl.origin}/api/auth`;
  const acsUrl = `${req.nextUrl.origin}/api/auth/callback/saml2`;
  const samlXml = `<samlp:AuthnRequest xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" ID="${requestId}" Version="2.0" IssueInstant="${new Date().toISOString()}" AssertionConsumerServiceURL="${acsUrl}"><saml:Issuer xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion">${issuer}</saml:Issuer></samlp:AuthnRequest>`;
  const encodedRequest = Buffer.from(samlXml, "utf8").toString("base64");

  targetUrl.searchParams.set("SAMLRequest", encodedRequest);
  targetUrl.searchParams.set("RelayState", ws.id);

  return NextResponse.json({
    ok: true,
    data: {
      workspaceName: ws.name,
      redirectUrl: targetUrl.toString(),
    },
  });
}
