import crypto from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { authFailed, resolveVcaasContext } from "@/app/api/vcaas/_shared";
import { getDb } from "@/db";
import { organizationMembers, organizations, userProjects, workspaces } from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import {
  ensureUserCanManageOrg,
  ensureWorkspaceOrganization,
  listUserOrganizations,
} from "@/lib/organizations";
import { canAdminWorkspaceRole, listUserWorkspaces } from "@/lib/workspaces";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await resolveVcaasContext(req, { rateScope: "vcaas-read" });
  if (authFailed(auth)) return auth.response;

  const userWorkspaces = await listUserWorkspaces(auth.team.userId);
  const requestedWs = req.nextUrl.searchParams.get("workspaceId")?.trim();
  const activeWs =
    userWorkspaces.find((w) => w.id === requestedWs) ||
    userWorkspaces.find((w) => w.id === auth.team.activeWorkspaceId) ||
    userWorkspaces[0];

  if (activeWs) {
    await ensureWorkspaceOrganization(activeWs.id, auth.team.userId);
  }

  const orgs = await listUserOrganizations(auth.team.userId);
  const requestedOrgId = req.nextUrl.searchParams.get("organizationId")?.trim();
  const activeOrg = orgs.find((o) => o.id === requestedOrgId) || orgs[0] || null;

  const db = getDb();
  const orgWorkspaces = activeOrg
    ? await db
        .select({
          id: workspaces.id,
          name: workspaces.name,
          slug: workspaces.slug,
          plan: workspaces.plan,
          ssoEnabled: workspaces.ssoEnabled,
          scimEnabled: workspaces.scimEnabled,
          internalPublishOnly: workspaces.internalPublishOnly,
          securityScanSchedule: workspaces.securityScanSchedule,
        })
        .from(workspaces)
        .where(eq(workspaces.organizationId, activeOrg.id))
    : [];

  const orgWsIds = orgWorkspaces.map((w) => w.id);
  const orgProjects =
    orgWsIds.length > 0
      ? await db
          .select({
            projectId: userProjects.vcaasProjectId,
            workspaceId: userProjects.workspaceId,
            title: userProjects.title,
            isPublic: userProjects.isPublic,
            lastSecurityScore: userProjects.lastSecurityScore,
          })
          .from(userProjects)
          .where(inArray(userProjects.workspaceId, orgWsIds))
      : [];

  return NextResponse.json({
    ok: true,
    data: {
      organizations: orgs,
      activeOrganization: activeOrg,
      orgWorkspaces,
      orgProjectsCount: orgProjects.length,
      allUserWorkspaces: userWorkspaces,
    },
  });
}

export async function POST(req: NextRequest) {
  const auth = await resolveVcaasContext(req, { rateScope: "vcaas-write" });
  if (authFailed(auth)) return auth.response;

  const body = (await req.json().catch(() => null)) as {
    action?: "create" | "assignWorkspace" | "updatePolicies";
    organizationId?: string;
    workspaceId?: string;
    name?: string;
    blockPublicPublishOnPii?: boolean;
    blockPublicPublishOnCritical?: boolean;
    requireApprovalForPublicPublish?: boolean;
    requireApprovalForByocDeploy?: boolean;
    enforceSsoAcrossOrg?: boolean;
    defaultDataResidency?: "global" | "eu";
  } | null;

  const db = getDb();

  if (body?.action === "create") {
    const name = (body.name || "").trim().slice(0, 80);
    if (!name) {
      return NextResponse.json({ ok: false, error: "Organization name is required." }, { status: 400 });
    }
    const slug = `org-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 24)}-${crypto.randomBytes(3).toString("hex")}`;
    const [created] = await db
      .insert(organizations)
      .values({
        name,
        slug,
        ownerUserId: auth.team.userId,
        plan: "enterprise",
      })
      .returning();

    await db.insert(organizationMembers).values({
      organizationId: created.id,
      userId: auth.team.userId,
      role: "owner",
    });

    if (body.workspaceId) {
      await db.update(workspaces).set({ organizationId: created.id }).where(eq(workspaces.id, body.workspaceId));
    }

    await recordAuditLog({
      actorUserId: auth.team.userId,
      action: "org.created",
      resourceType: "organization",
      resourceId: created.id,
      ipAddress: auth.team.ipAddress,
      details: { organizationId: created.id, name },
    });

    return NextResponse.json({ ok: true, data: created });
  }

  const orgId = body?.organizationId?.trim() || "";
  if (!orgId) {
    return NextResponse.json({ ok: false, error: "organizationId is required." }, { status: 400 });
  }

  const perm = await ensureUserCanManageOrg(orgId, auth.team.userId);
  if (!perm.allowed) {
    return NextResponse.json({ ok: false, error: "Organization Owner/Admin permission required." }, { status: 403 });
  }

  if (body?.action === "assignWorkspace") {
    const wsId = body.workspaceId?.trim() || "";
    const userWorkspaces = await listUserWorkspaces(auth.team.userId);
    const ws = userWorkspaces.find((w) => w.id === wsId);
    if (!ws || !canAdminWorkspaceRole(ws.role)) {
      return NextResponse.json({ ok: false, error: "You must be an Owner/Admin of the workspace being linked." }, { status: 403 });
    }
    await db.update(workspaces).set({ organizationId: orgId, updatedAt: new Date() }).where(eq(workspaces.id, wsId));
    await recordAuditLog({
      actorUserId: auth.team.userId,
      action: "org.workspace_linked",
      resourceType: "organization",
      resourceId: orgId,
      ipAddress: auth.team.ipAddress,
      details: { organizationId: orgId, workspaceId: wsId },
    });
    return NextResponse.json({ ok: true });
  }

  if (body?.action === "updatePolicies") {
    const updates: Partial<typeof organizations.$inferInsert> = { updatedAt: new Date() };
    if (typeof body.blockPublicPublishOnPii === "boolean") updates.blockPublicPublishOnPii = body.blockPublicPublishOnPii;
    if (typeof body.blockPublicPublishOnCritical === "boolean") updates.blockPublicPublishOnCritical = body.blockPublicPublishOnCritical;
    if (typeof body.requireApprovalForPublicPublish === "boolean") updates.requireApprovalForPublicPublish = body.requireApprovalForPublicPublish;
    if (typeof body.requireApprovalForByocDeploy === "boolean") updates.requireApprovalForByocDeploy = body.requireApprovalForByocDeploy;
    if (typeof body.enforceSsoAcrossOrg === "boolean") updates.enforceSsoAcrossOrg = body.enforceSsoAcrossOrg;
    if (body.defaultDataResidency === "global" || body.defaultDataResidency === "eu") {
      updates.defaultDataResidency = body.defaultDataResidency;
    }
    if (typeof body.name === "string" && body.name.trim()) {
      updates.name = body.name.trim().slice(0, 80);
    }

    const [updated] = await db.update(organizations).set(updates).where(eq(organizations.id, orgId)).returning();
    await recordAuditLog({
      actorUserId: auth.team.userId,
      action: "org.policies_updated",
      resourceType: "organization",
      resourceId: orgId,
      ipAddress: auth.team.ipAddress,
      details: { organizationId: orgId, policies: updates },
    });

    return NextResponse.json({ ok: true, data: updated });
  }

  return NextResponse.json({ ok: false, error: "Unsupported organization action." }, { status: 400 });
}
