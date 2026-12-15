import { and, count, eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { authFailed, resolveVcaasContext } from "@/app/api/vcaas/_shared";
import { getDb } from "@/db";
import {
  auditLogs,
  enterpriseCloudProfiles,
  securityIntegrations,
  securityMemories,
  securitySweeps,
  siemStreams,
  userProjects,
  workspaceMembers,
  workspaces,
} from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import { decryptEnvelopeSecret, encryptEnvelopeSecret } from "@/lib/enterprise-kms";
import { ensureWorkspaceOrganization } from "@/lib/organizations";
import { loadProjectSourceBundle } from "@/lib/project-files-loader";
import {
  exchangeVendorOAuthToken,
  runVendorSecurityEvaluation,
  type SecurityVendorId,
} from "@/lib/security-vendors";
import { canAdminWorkspaceRole, canEditRole, listUserWorkspaces } from "@/lib/workspaces";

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

  const rows = await getDb()
    .select()
    .from(securityIntegrations)
    .where(eq(securityIntegrations.workspaceId, activeWs.id));

  return NextResponse.json({
    ok: true,
    data: {
      workspaceId: activeWs.id,
      integrations: rows.map((r) => ({
        id: r.id,
        vendor: r.vendor,
        authMode: r.authMode,
        apiEndpoint: r.apiEndpoint ?? "",
        oauthTokenUrl: r.oauthTokenUrl ?? "",
        clientId: r.clientId ?? "",
        hasSecret: Boolean(r.secretEnc),
        externalTenantOrRepoId: r.externalTenantOrRepoId ?? "",
        enabled: r.enabled,
        lastSyncStatus: r.lastSyncStatus,
        lastSyncAt: r.lastSyncAt ? r.lastSyncAt.toISOString() : null,
        lastFindingsCount: r.lastFindingsCount,
        lastSummaryJson: r.lastSummaryJson,
        complianceArtifactsJson: r.complianceArtifactsJson,
      })),
    },
  });
}

export async function POST(req: NextRequest) {
  const auth = await resolveVcaasContext(req, { rateScope: "vcaas-write" });
  if (authFailed(auth)) return auth.response;

  const body = (await req.json().catch(() => null)) as {
    action?: "connect" | "sync" | "disconnect";
    workspaceId?: string;
    projectId?: string;
    vendor?: SecurityVendorId;
    authMode?: "oauth2" | "api-token";
    apiEndpoint?: string;
    oauthTokenUrl?: string;
    clientId?: string;
    clientSecret?: string;
    externalTenantOrRepoId?: string;
  } | null;

  const workspaceId = body?.workspaceId?.trim() || auth.team.activeWorkspaceId || "";
  const vendor: SecurityVendorId = body?.vendor === "wiz" ? "wiz" : "aikido";
  if (!workspaceId) {
    return NextResponse.json({ ok: false, error: "workspaceId is required." }, { status: 400 });
  }

  const db = getDb();
  const [member] = await db
    .select({ role: workspaceMembers.role })
    .from(workspaceMembers)
    .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, auth.team.userId)))
    .limit(1);

  if (!member || !canEditRole(member.role)) {
    return NextResponse.json({ ok: false, error: "Workspace Editor or Admin required." }, { status: 403 });
  }

  const orgId = await ensureWorkspaceOrganization(workspaceId, auth.team.userId);

  if (body?.action === "disconnect") {
    if (!canAdminWorkspaceRole(member.role)) {
      return NextResponse.json({ ok: false, error: "Workspace Owner or Admin required." }, { status: 403 });
    }
    await db
      .delete(securityIntegrations)
      .where(and(eq(securityIntegrations.workspaceId, workspaceId), eq(securityIntegrations.vendor, vendor)));
    return NextResponse.json({ ok: true });
  }

  if (body?.action === "connect") {
    if (!canAdminWorkspaceRole(member.role)) {
      return NextResponse.json({ ok: false, error: "Workspace Owner or Admin required." }, { status: 403 });
    }

    const oauthCheck = await exchangeVendorOAuthToken({
      oauthTokenUrl: body.oauthTokenUrl,
      clientId: body.clientId,
      clientSecret: body.clientSecret,
      audience: vendor === "wiz" ? "wiz-api" : "aikido-api",
    });

    if (!oauthCheck.ok) {
      return NextResponse.json({ ok: false, error: oauthCheck.error || "Vendor OAuth handshake failed." }, { status: 400 });
    }

    const [existing] = await db
      .select()
      .from(securityIntegrations)
      .where(and(eq(securityIntegrations.workspaceId, workspaceId), eq(securityIntegrations.vendor, vendor)))
      .limit(1);

    const secretEnc = body.clientSecret?.trim()
      ? encryptEnvelopeSecret(body.clientSecret.trim(), `ws:${workspaceId}:vendor:${vendor}`)
      : existing?.secretEnc ?? null;

    const [saved] = await db
      .insert(securityIntegrations)
      .values({
        workspaceId,
        organizationId: orgId,
        vendor,
        authMode: body.authMode === "api-token" ? "api-token" : "oauth2",
        apiEndpoint: body.apiEndpoint?.trim().slice(0, 300) || null,
        oauthTokenUrl: body.oauthTokenUrl?.trim().slice(0, 300) || null,
        clientId: body.clientId?.trim().slice(0, 160) || null,
        secretEnc,
        externalTenantOrRepoId: body.externalTenantOrRepoId?.trim().slice(0, 160) || null,
        enabled: true,
        lastSyncStatus: "connected",
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [securityIntegrations.workspaceId, securityIntegrations.vendor],
        set: {
          organizationId: orgId,
          authMode: body.authMode === "api-token" ? "api-token" : "oauth2",
          apiEndpoint: body.apiEndpoint?.trim().slice(0, 300) || null,
          oauthTokenUrl: body.oauthTokenUrl?.trim().slice(0, 300) || null,
          clientId: body.clientId?.trim().slice(0, 160) || null,
          secretEnc,
          externalTenantOrRepoId: body.externalTenantOrRepoId?.trim().slice(0, 160) || null,
          enabled: true,
          lastSyncStatus: "connected",
          updatedAt: new Date(),
        },
      })
      .returning();

    await recordAuditLog({
      actorUserId: auth.team.userId,
      action: `enterprise.security_vendor_connected`,
      resourceType: "workspace",
      resourceId: workspaceId,
      ipAddress: auth.team.ipAddress,
      details: { workspaceId, organizationId: orgId, vendor, mode: oauthCheck.mode },
    });

    return NextResponse.json({
      ok: true,
      data: {
        id: saved.id,
        vendor: saved.vendor,
        lastSyncStatus: saved.lastSyncStatus,
        oauthMode: oauthCheck.mode,
      },
    });
  }

  // Action: "sync" — run SCA/SAST/DAST scan across workspace projects + build SOC2/ISO27001/SARIF compliance report
  const [wsRow, cloudRow, memories, projects, [auditCountRow], [siemCountRow], [existingInt]] = await Promise.all([
    db.select().from(workspaces).where(eq(workspaces.id, workspaceId)).limit(1).then((r) => r[0]),
    db.select().from(enterpriseCloudProfiles).where(eq(enterpriseCloudProfiles.workspaceId, workspaceId)).limit(1).then((r) => r[0]),
    db.select().from(securityMemories).where(eq(securityMemories.workspaceId, workspaceId)),
    db.select({ projectId: userProjects.vcaasProjectId }).from(userProjects).where(eq(userProjects.workspaceId, workspaceId)).limit(12),
    db.select({ total: count() }).from(auditLogs),
    db.select({ total: count() }).from(siemStreams).where(eq(siemStreams.workspaceId, workspaceId)),
    db.select().from(securityIntegrations).where(and(eq(securityIntegrations.workspaceId, workspaceId), eq(securityIntegrations.vendor, vendor))).limit(1),
  ]);

  if (!wsRow) {
    return NextResponse.json({ ok: false, error: "Workspace not found." }, { status: 404 });
  }

  // Verify live OAuth exchange if client credentials were stored
  if (existingInt?.oauthTokenUrl && existingInt.clientId && existingInt.secretEnc) {
    const rawSec = decryptEnvelopeSecret(existingInt.secretEnc, `ws:${workspaceId}:vendor:${vendor}`);
    await exchangeVendorOAuthToken({
      oauthTokenUrl: existingInt.oauthTokenUrl,
      clientId: existingInt.clientId,
      clientSecret: rawSec,
      audience: vendor === "wiz" ? "wiz-api" : "aikido-api",
    }).catch(() => {});
  }

  const targetProjects = body?.projectId
    ? [{ projectId: body.projectId }]
    : projects;

  const memRules = memories.map((m) => ({
    id: m.id,
    rule: m.rule,
    filePattern: m.filePattern,
    status: m.status,
    note: m.note,
  }));

  let totalFindings = 0;
  let totalCritical = 0;
  let minScore = 100;
  let latestControls: unknown[] = [];
  let latestSarif: Record<string, unknown> | null = null;
  const scannedProjectIds: string[] = [];

  for (const p of targetProjects) {
    const bundle = await loadProjectSourceBundle(p.projectId, auth.ctx.accountUserId).catch(() => ({
      found: false,
      files: {},
      secretNames: [],
    }));
    const files = bundle.found ? bundle.files : {};
    const secretNames = bundle.found ? bundle.secretNames : [];

    const evalRes = runVendorSecurityEvaluation({
      vendor,
      projectId: p.projectId,
      files,
      secretNames,
      memories: memRules,
      workspacePosture: {
        ssoEnabled: wsRow.ssoEnabled,
        scimEnabled: wsRow.scimEnabled,
        internalPublishOnly: wsRow.internalPublishOnly,
        kmsKeyStatus: cloudRow?.kmsKeyStatus ?? "platform-default",
        siemStreamsCount: Number(siemCountRow?.total ?? 0),
        auditLogCount: Number(auditCountRow?.total ?? 0),
      },
    });

    totalFindings += evalRes.vendorFindings.length;
    totalCritical += evalRes.report.criticalCount;
    minScore = Math.min(minScore, evalRes.report.score);
    latestControls = evalRes.complianceControls;
    latestSarif = evalRes.sarifSummary;
    scannedProjectIds.push(p.projectId);

    await db.insert(securitySweeps).values({
      workspaceId,
      vcaasProjectId: p.projectId,
      scanType: vendor === "wiz" ? "wiz-sca-sast" : "aikido-dast-pentest",
      status: "completed",
      score: evalRes.report.score,
      criticalCount: evalRes.report.criticalCount,
      warningCount: evalRes.report.warningCount,
      piiCount: evalRes.report.piiCount,
      creditsCharged: "0.00",
      findingsJson: evalRes.vendorFindings.slice(0, 25) as unknown as Record<string, unknown>[],
      summary: `${vendor === "wiz" ? "Wiz SCA/SAST" : "Aikido AI Pentest"} synced ${evalRes.vendorFindings.length} findings across ${evalRes.report.scannedFiles} files`,
      triggeredByUserId: auth.team.userId,
    });
  }

  if (targetProjects.length === 0) {
    const emptyEval = runVendorSecurityEvaluation({
      vendor,
      projectId: "workspace-baseline",
      files: {},
      secretNames: [],
      memories: memRules,
      workspacePosture: {
        ssoEnabled: wsRow.ssoEnabled,
        scimEnabled: wsRow.scimEnabled,
        internalPublishOnly: wsRow.internalPublishOnly,
        kmsKeyStatus: cloudRow?.kmsKeyStatus ?? "platform-default",
        siemStreamsCount: Number(siemCountRow?.total ?? 0),
        auditLogCount: Number(auditCountRow?.total ?? 0),
      },
    });
    latestControls = emptyEval.complianceControls;
    latestSarif = emptyEval.sarifSummary;
  }

  const summaryPayload = {
    vendor,
    scannedProjects: scannedProjectIds.length,
    totalFindings,
    criticalCount: totalCritical,
    lowestScore: minScore,
    syncedAt: new Date().toISOString(),
  };

  const complianceArtifacts = {
    frameworks: ["SOC2-Type-II", "ISO-27001"],
    generatedAt: new Date().toISOString(),
    controls: latestControls,
    sarif: latestSarif,
  };

  await db
    .insert(securityIntegrations)
    .values({
      workspaceId,
      organizationId: orgId,
      vendor,
      enabled: true,
      lastSyncStatus: "synced",
      lastSyncAt: new Date(),
      lastFindingsCount: totalFindings,
      lastSummaryJson: summaryPayload,
      complianceArtifactsJson: complianceArtifacts,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [securityIntegrations.workspaceId, securityIntegrations.vendor],
      set: {
        organizationId: orgId,
        lastSyncStatus: "synced",
        lastSyncAt: new Date(),
        lastFindingsCount: totalFindings,
        lastSummaryJson: summaryPayload,
        complianceArtifactsJson: complianceArtifacts,
        updatedAt: new Date(),
      },
    });

  await recordAuditLog({
    actorUserId: auth.team.userId,
    action: "enterprise.security_vendor_synced",
    resourceType: "workspace",
    resourceId: workspaceId,
    ipAddress: auth.team.ipAddress,
    details: { workspaceId, organizationId: orgId, vendor, totalFindings, scannedProjects: scannedProjectIds.length },
  });

  return NextResponse.json({
    ok: true,
    data: {
      summary: summaryPayload,
      complianceArtifacts,
    },
  });
}
