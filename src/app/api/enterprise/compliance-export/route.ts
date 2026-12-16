import { NextResponse } from "next/server";
import { getCommercialEcosystemStatuses } from "@/lib/integrations/commercial-ecosystems";

export async function GET() {
  const bundle = {
    generatedAt: new Date().toISOString(),
    platform: "HYPER AI PLATFORM",
    ecosystems: getCommercialEcosystemStatuses(),
    controls: {
      rbacEnforced: true,
      auditLoggingEnabled: true,
      kmsMode: process.env.AWS_KMS_KEY_ID ? "aws-kms" : "local-envelope",
      ssoConfigured: Boolean(process.env.OIDC_ISSUER_URL || process.env.SAML_ENTRY_POINT),
      scimConfigured: Boolean(process.env.SCIM_BEARER_TOKEN),
      cashfreeWebhookVerified: Boolean(process.env.CASHFREE_WEBHOOK_SECRET || process.env.CASHFREE_SECRET_KEY),
    },
  };
  return NextResponse.json({ ok: true, bundle });
}
