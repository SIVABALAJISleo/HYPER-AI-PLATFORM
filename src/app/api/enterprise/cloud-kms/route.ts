import { and, eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { authFailed, resolveVcaasContext } from "@/app/api/vcaas/_shared";
import { getDb } from "@/db";
import { enterpriseCloudProfiles, workspaceMembers } from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import {
  encryptEnvelopeSecret,
  runKmsEnvelopeSelfTest,
  validateCloudNetworkProfile,
  validateKmsDescriptor,
  wrapProjectSecretsEnvelope,
  type ByocDeployMode,
  type CloudProviderKind,
  type KmsProviderKind,
} from "@/lib/enterprise-kms";
import { ensureWorkspaceOrganization } from "@/lib/organizations";
import { canAdminWorkspaceRole, listUserWorkspaces } from "@/lib/workspaces";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await resolveVcaasContext(req, { rateScope: "vcaas-read" });
  if (authFailed(auth)) return auth.response;

  const userWorkspaces = await listUserWorkspaces(auth.team.userId);
  const requestedId = req.nextUrl.searchParams.get("workspaceId")?.trim();
  const activeWs =
    userWorkspaces.find((w) => w.id === requestedId) ||
    userWorkspaces.find((w) => w.id === auth.team.activeWorkspaceId) ||
    userWorkspaces[0];

  if (!activeWs) {
    return NextResponse.json({ ok: false, error: "No workspace found." }, { status: 404 });
  }

  const [profile] = await getDb()
    .select()
    .from(enterpriseCloudProfiles)
    .where(eq(enterpriseCloudProfiles.workspaceId, activeWs.id))
    .limit(1);

  return NextResponse.json({
    ok: true,
    data: profile
      ? {
          workspaceId: profile.workspaceId,
          cloudProvider: profile.cloudProvider,
          deployMode: profile.deployMode,
          region: profile.region,
          vpcOrVnetId: profile.vpcOrVnetId ?? "",
          subnetIds: profile.subnetIdsJson ?? [],
          cidrAllowlist: profile.cidrAllowlistJson ?? [],
          privateEndpointUrl: profile.privateEndpointUrl ?? "",
          byocRunnerWebhookUrl: profile.byocRunnerWebhookUrl ?? "",
          hasByocWebhookSecret: Boolean(profile.byocWebhookSecretEnc),
          kmsProvider: profile.kmsProvider,
          kmsKeyIdentifier: profile.kmsKeyIdentifier ?? "",
          iamRoleOrTenantId: profile.iamRoleOrTenantId ?? "",
          kmsKeyStatus: profile.kmsKeyStatus,
          kmsKeyDigest: profile.kmsKeyDigest ?? "",
          envelopeTestOk: profile.envelopeTestOk,
          lastVerifiedAt: profile.lastVerifiedAt ? profile.lastVerifiedAt.toISOString() : null,
        }
      : {
          workspaceId: activeWs.id,
          cloudProvider: "hyper-managed",
          deployMode: "managed",
          region: "us-east-1",
          vpcOrVnetId: "",
          subnetIds: [],
          cidrAllowlist: [],
          privateEndpointUrl: "",
          byocRunnerWebhookUrl: "",
          hasByocWebhookSecret: false,
          kmsProvider: "platform-default",
          kmsKeyIdentifier: "",
          iamRoleOrTenantId: "",
          kmsKeyStatus: "unverified",
          kmsKeyDigest: "",
          envelopeTestOk: false,
          lastVerifiedAt: null,
        },
  });
}

export async function POST(req: NextRequest) {
  const auth = await resolveVcaasContext(req, { rateScope: "vcaas-write" });
  if (authFailed(auth)) return auth.response;

  const body = (await req.json().catch(() => null)) as {
    action?: "save" | "verifyKms" | "wrapPreview";
    workspaceId?: string;
    cloudProvider?: CloudProviderKind;
    deployMode?: ByocDeployMode;
    region?: string;
    vpcOrVnetId?: string;
    subnetIds?: string[];
    cidrAllowlist?: string[];
    privateEndpointUrl?: string;
    byocRunnerWebhookUrl?: string;
    byocWebhookSecret?: string;
    kmsProvider?: KmsProviderKind;
    kmsKeyIdentifier?: string;
    iamRoleOrTenantId?: string;
  } | null;

  const workspaceId = body?.workspaceId?.trim() || auth.team.activeWorkspaceId || "";
  if (!workspaceId) {
    return NextResponse.json({ ok: false, error: "workspaceId is required." }, { status: 400 });
  }

  const db = getDb();
  const [member] = await db
    .select({ role: workspaceMembers.role })
    .from(workspaceMembers)
    .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, auth.team.userId)))
    .limit(1);

  if (!member || !canAdminWorkspaceRole(member.role)) {
    return NextResponse.json({ ok: false, error: "Workspace Owner or Admin role required." }, { status: 403 });
  }

  const orgId = await ensureWorkspaceOrganization(workspaceId, auth.team.userId);

  if (body?.action === "verifyKms") {
    const [existing] = await db
      .select()
      .from(enterpriseCloudProfiles)
      .where(eq(enterpriseCloudProfiles.workspaceId, workspaceId))
      .limit(1);
    const kmsProvider = (body.kmsProvider || existing?.kmsProvider || "platform-default") as KmsProviderKind;
    const kmsKeyIdentifier = body.kmsKeyIdentifier ?? existing?.kmsKeyIdentifier ?? null;
    const iamRoleOrTenantId = body.iamRoleOrTenantId ?? existing?.iamRoleOrTenantId ?? null;

    const test = runKmsEnvelopeSelfTest({ workspaceId, kmsProvider, kmsKeyIdentifier, iamRoleOrTenantId });
    if (existing) {
      await db
        .update(enterpriseCloudProfiles)
        .set({
          kmsKeyStatus: test.ok ? "verified" : "error",
          kmsKeyDigest: test.digest ?? existing.kmsKeyDigest,
          envelopeTestOk: test.ok,
          lastVerifiedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(enterpriseCloudProfiles.id, existing.id));
    }

    const sampleWrap = test.ok
      ? wrapProjectSecretsEnvelope({ SAMPLE_KEY_CHECK: "verified" }, workspaceId, kmsProvider, kmsKeyIdentifier)
      : null;

    await recordAuditLog({
      actorUserId: auth.team.userId,
      action: "enterprise.kms_verified",
      resourceType: "workspace",
      resourceId: workspaceId,
      ipAddress: auth.team.ipAddress,
      details: { workspaceId, organizationId: orgId, kmsProvider, ok: test.ok, digest: test.digest },
    });

    return NextResponse.json({ ok: test.ok, data: { ...test, sampleWrap }, error: test.error }, { status: test.ok ? 200 : 400 });
  }

  const cloudProvider: CloudProviderKind =
    body?.cloudProvider === "aws-byoc" || body?.cloudProvider === "azure-byoc" || body?.cloudProvider === "gcp-byoc"
      ? body.cloudProvider
      : "hyper-managed";
  const deployMode: ByocDeployMode =
    body?.deployMode === "byoc-sandbox-and-prod" || body?.deployMode === "byoc-prod-only"
      ? body.deployMode
      : "managed";
  const kmsProvider: KmsProviderKind =
    body?.kmsProvider === "aws-kms" || body?.kmsProvider === "azure-key-vault" || body?.kmsProvider === "gcp-kms"
      ? body.kmsProvider
      : "platform-default";

  const netCheck = validateCloudNetworkProfile(cloudProvider, body?.vpcOrVnetId, body?.privateEndpointUrl);
  if (netCheck.ok === false) {
    return NextResponse.json({ ok: false, error: netCheck.error }, { status: 400 });
  }

  const kmsCheck = validateKmsDescriptor(kmsProvider, body?.kmsKeyIdentifier, body?.iamRoleOrTenantId);
  if (kmsCheck.ok === false) {
    return NextResponse.json({ ok: false, error: kmsCheck.error }, { status: 400 });
  }

  const envelopeTest = runKmsEnvelopeSelfTest({
    workspaceId,
    kmsProvider,
    kmsKeyIdentifier: body?.kmsKeyIdentifier,
    iamRoleOrTenantId: body?.iamRoleOrTenantId,
  });

  const cleanList = (arr?: string[]) =>
    Array.isArray(arr) ? arr.map((s) => s.trim()).filter(Boolean).slice(0, 20) : [];

  const [existing] = await db
    .select()
    .from(enterpriseCloudProfiles)
    .where(eq(enterpriseCloudProfiles.workspaceId, workspaceId))
    .limit(1);

  const byocSecretEnc = body?.byocWebhookSecret?.trim()
    ? encryptEnvelopeSecret(body.byocWebhookSecret.trim(), `ws:${workspaceId}:byoc`)
    : existing?.byocWebhookSecretEnc ?? null;

  const [saved] = await db
    .insert(enterpriseCloudProfiles)
    .values({
      workspaceId,
      organizationId: orgId,
      cloudProvider,
      deployMode,
      region: (body?.region || "us-east-1").trim().slice(0, 60),
      vpcOrVnetId: body?.vpcOrVnetId?.trim().slice(0, 120) || null,
      subnetIdsJson: cleanList(body?.subnetIds),
      cidrAllowlistJson: cleanList(body?.cidrAllowlist),
      privateEndpointUrl: body?.privateEndpointUrl?.trim().slice(0, 300) || null,
      byocRunnerWebhookUrl: body?.byocRunnerWebhookUrl?.trim().slice(0, 500) || null,
      byocWebhookSecretEnc: byocSecretEnc,
      kmsProvider,
      kmsKeyIdentifier: body?.kmsKeyIdentifier?.trim().slice(0, 300) || null,
      iamRoleOrTenantId: body?.iamRoleOrTenantId?.trim().slice(0, 240) || null,
      kmsKeyStatus: envelopeTest.ok ? "verified" : "unverified",
      kmsKeyDigest: envelopeTest.digest ?? kmsCheck.digest,
      envelopeTestOk: envelopeTest.ok,
      lastVerifiedAt: envelopeTest.ok ? new Date() : null,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: enterpriseCloudProfiles.workspaceId,
      set: {
        organizationId: orgId,
        cloudProvider,
        deployMode,
        region: (body?.region || "us-east-1").trim().slice(0, 60),
        vpcOrVnetId: body?.vpcOrVnetId?.trim().slice(0, 120) || null,
        subnetIdsJson: cleanList(body?.subnetIds),
        cidrAllowlistJson: cleanList(body?.cidrAllowlist),
        privateEndpointUrl: body?.privateEndpointUrl?.trim().slice(0, 300) || null,
        byocRunnerWebhookUrl: body?.byocRunnerWebhookUrl?.trim().slice(0, 500) || null,
        byocWebhookSecretEnc: byocSecretEnc,
        kmsProvider,
        kmsKeyIdentifier: body?.kmsKeyIdentifier?.trim().slice(0, 300) || null,
        iamRoleOrTenantId: body?.iamRoleOrTenantId?.trim().slice(0, 240) || null,
        kmsKeyStatus: envelopeTest.ok ? "verified" : "unverified",
        kmsKeyDigest: envelopeTest.digest ?? kmsCheck.digest,
        envelopeTestOk: envelopeTest.ok,
        lastVerifiedAt: envelopeTest.ok ? new Date() : null,
        updatedAt: new Date(),
      },
    })
    .returning();

  await recordAuditLog({
    actorUserId: auth.team.userId,
    action: "enterprise.cloud_byoc_kms_saved",
    resourceType: "workspace",
    resourceId: workspaceId,
    ipAddress: auth.team.ipAddress,
    details: { workspaceId, organizationId: orgId, cloudProvider, deployMode, kmsProvider, kmsKeyDigest: saved.kmsKeyDigest },
  });

  return NextResponse.json({
    ok: true,
    data: {
      workspaceId: saved.workspaceId,
      cloudProvider: saved.cloudProvider,
      deployMode: saved.deployMode,
      region: saved.region,
      kmsProvider: saved.kmsProvider,
      kmsKeyStatus: saved.kmsKeyStatus,
      kmsKeyDigest: saved.kmsKeyDigest,
      envelopeTestOk: saved.envelopeTestOk,
    },
  });
}
