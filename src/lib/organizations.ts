import crypto from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import { getDb, isDatabaseConfigured } from "@/db";
import {
  enterpriseCloudProfiles,
  organizationMembers,
  organizations,
  publishApprovalRequests,
  securityMemories,
  userProjects,
  workspaceMembers,
  workspaces,
} from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import { loadProjectSourceBundle } from "@/lib/project-files-loader";
import { scanProjectSecurity } from "@/lib/security-scanner";

export type OrganizationRole = "owner" | "admin" | "security_officer" | "member";

export function canReviewOrgApprovals(role: string | null | undefined): boolean {
  return role === "owner" || role === "admin" || role === "security_officer";
}

export interface OrganizationSummary {
  id: string;
  name: string;
  slug: string;
  plan: string;
  role: OrganizationRole;
  blockPublicPublishOnPii: boolean;
  blockPublicPublishOnCritical: boolean;
  requireApprovalForPublicPublish: boolean;
  requireApprovalForByocDeploy: boolean;
  enforceSsoAcrossOrg: boolean;
  defaultDataResidency: string;
  workspaceCount: number;
  pendingApprovalsCount: number;
}

/** Ensures a workspace has a backing Organization (creating a default org if unattached) so org governance works out of the box. */
export async function ensureWorkspaceOrganization(workspaceId: string, actorUserId: string): Promise<string | null> {
  if (!isDatabaseConfigured() || !workspaceId) return null;
  const db = getDb();
  const [ws] = await db
    .select({ id: workspaces.id, name: workspaces.name, organizationId: workspaces.organizationId, ownerUserId: workspaces.ownerUserId })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .limit(1);
  if (!ws) return null;
  if (ws.organizationId) return ws.organizationId;

  const ownerId = ws.ownerUserId || actorUserId;
  const existingOrg = await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.ownerUserId, ownerId))
    .limit(1);

  let orgId = existingOrg[0]?.id;
  if (!orgId) {
    const slug = `org-${ownerId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 10).toLowerCase() || "team"}-${crypto.randomBytes(3).toString("hex")}`;
    const [created] = await db
      .insert(organizations)
      .values({
        name: `${ws.name.replace(/'s Workspace$/i, "")} Organization`,
        slug,
        ownerUserId: ownerId,
        plan: "enterprise",
      })
      .returning({ id: organizations.id });
    orgId = created.id;
    await db
      .insert(organizationMembers)
      .values({ organizationId: orgId, userId: ownerId, role: "owner" })
      .onConflictDoNothing();
  }

  await db.update(workspaces).set({ organizationId: orgId }).where(eq(workspaces.id, ws.id));
  await db
    .insert(organizationMembers)
    .values({ organizationId: orgId, userId: actorUserId, role: actorUserId === ownerId ? "owner" : "admin" })
    .onConflictDoNothing();

  return orgId;
}

export async function listUserOrganizations(userId: string): Promise<OrganizationSummary[]> {
  if (!isDatabaseConfigured()) return [];
  const db = getDb();

  const memberships = await db
    .select({
      id: organizations.id,
      name: organizations.name,
      slug: organizations.slug,
      plan: organizations.plan,
      role: organizationMembers.role,
      blockPublicPublishOnPii: organizations.blockPublicPublishOnPii,
      blockPublicPublishOnCritical: organizations.blockPublicPublishOnCritical,
      requireApprovalForPublicPublish: organizations.requireApprovalForPublicPublish,
      requireApprovalForByocDeploy: organizations.requireApprovalForByocDeploy,
      enforceSsoAcrossOrg: organizations.enforceSsoAcrossOrg,
      defaultDataResidency: organizations.defaultDataResidency,
    })
    .from(organizationMembers)
    .innerJoin(organizations, eq(organizations.id, organizationMembers.organizationId))
    .where(eq(organizationMembers.userId, userId));

  if (memberships.length === 0) return [];
  const orgIds = memberships.map((m) => m.id);

  const [wsRows, pendingRows] = await Promise.all([
    db
      .select({ organizationId: workspaces.organizationId })
      .from(workspaces)
      .where(inArray(workspaces.organizationId, orgIds)),
    db
      .select({ organizationId: publishApprovalRequests.organizationId })
      .from(publishApprovalRequests)
      .where(
        and(
          inArray(publishApprovalRequests.organizationId, orgIds),
          eq(publishApprovalRequests.status, "pending")
        )
      ),
  ]);

  const wsCounts = new Map<string, number>();
  for (const w of wsRows) {
    if (w.organizationId) wsCounts.set(w.organizationId, (wsCounts.get(w.organizationId) || 0) + 1);
  }
  const pendingCounts = new Map<string, number>();
  for (const p of pendingRows) {
    if (p.organizationId) pendingCounts.set(p.organizationId, (pendingCounts.get(p.organizationId) || 0) + 1);
  }

  return memberships.map((m) => ({
    ...m,
    role: (m.role as OrganizationRole) || "member",
    workspaceCount: wsCounts.get(m.id) || 0,
    pendingApprovalsCount: pendingCounts.get(m.id) || 0,
  }));
}

export interface PublishGovernanceResult {
  allowed: boolean;
  approvalRequestId?: string;
  reason?: string;
  piiCount: number;
  criticalCount: number;
  findingsCount: number;
  byocProfile?: {
    cloudProvider: string;
    deployMode: string;
    region: string;
    vpcOrVnetId: string | null;
    kmsProvider: string;
    kmsKeyDigest: string | null;
    byocRunnerWebhookUrl: string | null;
    byocWebhookSecretEnc: string | null;
  } | null;
}

/**
 * Evaluates cross-workspace Organization security policies and BYOC approval gates
 * before allowing public Showcase visibility or production deployments.
 */
export async function evaluatePublishGovernance(params: {
  projectId: string;
  userId: string;
  requestType: "public-publish" | "byoc-deploy";
  accountUserId?: string;
  ipAddress?: string | null;
}): Promise<PublishGovernanceResult> {
  if (!isDatabaseConfigured()) {
    return { allowed: true, piiCount: 0, criticalCount: 0, findingsCount: 0 };
  }
  const db = getDb();

  const [proj] = await db
    .select({ workspaceId: userProjects.workspaceId })
    .from(userProjects)
    .where(eq(userProjects.vcaasProjectId, params.projectId))
    .limit(1);

  if (!proj?.workspaceId) {
    return { allowed: true, piiCount: 0, criticalCount: 0, findingsCount: 0 };
  }

  const [ws] = await db
    .select({
      id: workspaces.id,
      organizationId: workspaces.organizationId,
      internalPublishOnly: workspaces.internalPublishOnly,
    })
    .from(workspaces)
    .where(eq(workspaces.id, proj.workspaceId))
    .limit(1);

  if (!ws) {
    return { allowed: true, piiCount: 0, criticalCount: 0, findingsCount: 0 };
  }

  const [cloudProfile] = await db
    .select()
    .from(enterpriseCloudProfiles)
    .where(eq(enterpriseCloudProfiles.workspaceId, ws.id))
    .limit(1);

  const byocSummary =
    cloudProfile && cloudProfile.cloudProvider !== "hyper-managed"
      ? {
          cloudProvider: cloudProfile.cloudProvider,
          deployMode: cloudProfile.deployMode,
          region: cloudProfile.region,
          vpcOrVnetId: cloudProfile.vpcOrVnetId,
          kmsProvider: cloudProfile.kmsProvider,
          kmsKeyDigest: cloudProfile.kmsKeyDigest,
          byocRunnerWebhookUrl: cloudProfile.byocRunnerWebhookUrl,
          byocWebhookSecretEnc: cloudProfile.byocWebhookSecretEnc,
        }
      : null;

  if (!ws.organizationId) {
    return { allowed: true, piiCount: 0, criticalCount: 0, findingsCount: 0, byocProfile: byocSummary };
  }

  const [org] = await db
    .select()
    .from(organizations)
    .where(eq(organizations.id, ws.organizationId))
    .limit(1);

  if (!org) {
    return { allowed: true, piiCount: 0, criticalCount: 0, findingsCount: 0, byocProfile: byocSummary };
  }

  // Check if an explicit approved waiver exists in the Action Center
  const [existingApproval] = await db
    .select({ id: publishApprovalRequests.id, status: publishApprovalRequests.status })
    .from(publishApprovalRequests)
    .where(
      and(
        eq(publishApprovalRequests.workspaceId, ws.id),
        eq(publishApprovalRequests.vcaasProjectId, params.projectId),
        eq(publishApprovalRequests.requestType, params.requestType)
      )
    )
    .orderBy(desc(publishApprovalRequests.createdAt))
    .limit(1);

  if (existingApproval?.status === "approved") {
    return { allowed: true, piiCount: 0, criticalCount: 0, findingsCount: 0, byocProfile: byocSummary };
  }

  // Check BYOC approval requirement
  if (params.requestType === "byoc-deploy" && byocSummary && org.requireApprovalForByocDeploy) {
    if (existingApproval?.status === "pending") {
      return {
        allowed: false,
        approvalRequestId: existingApproval.id,
        reason: "Organization policy requires Action Center approval before deploying into Customer Cloud (BYOC).",
        piiCount: 0,
        criticalCount: 0,
        findingsCount: 0,
        byocProfile: byocSummary,
      };
    }
    const [reqRow] = await db
      .insert(publishApprovalRequests)
      .values({
        organizationId: org.id,
        workspaceId: ws.id,
        vcaasProjectId: params.projectId,
        requestedByUserId: params.userId,
        requestType: "byoc-deploy",
        status: "pending",
        reason: `Customer Cloud (${byocSummary.cloudProvider} / ${byocSummary.region}) deploy awaits Org approval.`,
      })
      .returning({ id: publishApprovalRequests.id });

    await recordAuditLog({
      actorUserId: params.userId,
      action: "org.byoc_approval_requested",
      resourceType: "organization",
      resourceId: org.id,
      ipAddress: params.ipAddress,
      details: { workspaceId: ws.id, organizationId: org.id, projectId: params.projectId, approvalRequestId: reqRow.id },
    });

    return {
      allowed: false,
      approvalRequestId: reqRow.id,
      reason: "Customer Cloud (BYOC) deployment queued in Organization Action Center for security approval.",
      piiCount: 0,
      criticalCount: 0,
      findingsCount: 0,
      byocProfile: byocSummary,
    };
  }

  if (params.requestType !== "public-publish") {
    return { allowed: true, piiCount: 0, criticalCount: 0, findingsCount: 0, byocProfile: byocSummary };
  }

  // Scan project bundle with workspace Security Memories applied
  const bundle = await loadProjectSourceBundle(params.projectId, params.accountUserId).catch(() => ({
    found: false,
    files: {},
    secretNames: [],
  }));
  const memories = bundle.found
    ? await db.select().from(securityMemories).where(eq(securityMemories.workspaceId, ws.id))
    : [];

  const report = bundle.found
    ? scanProjectSecurity(params.projectId, bundle.files, bundle.secretNames, {
        includePii: org.blockPublicPublishOnPii,
        memories: memories.map((m) => ({
          id: m.id,
          rule: m.rule,
          filePattern: m.filePattern,
          status: m.status,
          note: m.note,
        })),
      })
    : null;

  const piiCount = report?.piiCount ?? 0;
  const criticalCount = report?.criticalCount ?? 0;
  const findingsCount = report?.findings.length ?? 0;

  const blockedReasons: string[] = [];
  if (org.blockPublicPublishOnPii && piiCount > 0) {
    blockedReasons.push(`${piiCount} PII exposure finding(s) detected`);
  }
  if (org.blockPublicPublishOnCritical && criticalCount > 0) {
    blockedReasons.push(`${criticalCount} critical vulnerability finding(s) detected`);
  }
  if (org.requireApprovalForPublicPublish) {
    blockedReasons.push("Organization policy requires explicit sign-off before public Showcase publishing");
  }

  if (blockedReasons.length === 0) {
    return { allowed: true, piiCount, criticalCount, findingsCount, byocProfile: byocSummary };
  }

  const combinedReason = blockedReasons.join("; ");
  let approvalId = existingApproval?.status === "pending" ? existingApproval.id : undefined;

  if (!approvalId) {
    const [inserted] = await db
      .insert(publishApprovalRequests)
      .values({
        organizationId: org.id,
        workspaceId: ws.id,
        vcaasProjectId: params.projectId,
        requestedByUserId: params.userId,
        requestType: "public-publish",
        status: "pending",
        reason: combinedReason,
        findingsCount,
        piiCount,
        criticalCount,
        findingsSnapshotJson: (report?.findings ?? []).slice(0, 15) as unknown as Record<string, unknown>[],
      })
      .returning({ id: publishApprovalRequests.id });
    approvalId = inserted.id;
  }

  await recordAuditLog({
    actorUserId: params.userId,
    action: "org.public_publish_blocked",
    resourceType: "organization",
    resourceId: org.id,
    ipAddress: params.ipAddress,
    details: {
      workspaceId: ws.id,
      organizationId: org.id,
      projectId: params.projectId,
      approvalRequestId: approvalId,
      piiCount,
      criticalCount,
    },
  });

  return {
    allowed: false,
    approvalRequestId: approvalId,
    reason: `Blocked by Organization policy: ${combinedReason}. Submitted to Org Action Center for review.`,
    piiCount,
    criticalCount,
    findingsCount,
    byocProfile: byocSummary,
  };
}

export async function ensureUserCanManageOrg(orgId: string, userId: string): Promise<{ allowed: boolean; role: string | null }> {
  const db = getDb();
  const [row] = await db
    .select({ role: organizationMembers.role })
    .from(organizationMembers)
    .where(and(eq(organizationMembers.organizationId, orgId), eq(organizationMembers.userId, userId)))
    .limit(1);
  if (row) return { allowed: canReviewOrgApprovals(row.role), role: row.role };

  // Fallback: check if user owns/admins any workspace in this org
  const [wsAdmin] = await db
    .select({ role: workspaceMembers.role })
    .from(workspaceMembers)
    .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
    .where(and(eq(workspaces.organizationId, orgId), eq(workspaceMembers.userId, userId)))
    .limit(1);

  const wsRole = wsAdmin?.role ?? null;
  return { allowed: wsRole === "owner" || wsRole === "admin", role: wsRole };
}
