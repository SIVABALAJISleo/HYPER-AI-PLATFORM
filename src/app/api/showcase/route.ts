import { and, desc, eq, ne } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { authFailed, enforceProjectScope, isRoutableProjectSlug, resolveVcaasContext } from "@/app/api/vcaas/_shared";
import { getDb, isDatabaseConfigured } from "@/db";
import { ensureEnterpriseSchema } from "@/db/ensure-enterprise";
import { user, userProjects, workspaces } from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import { getAuth } from "@/lib/auth";
import { evaluatePublishGovernance } from "@/lib/organizations";
import { getProjectAccess } from "@/lib/workspaces";

export const dynamic = "force-dynamic";

export interface ShowcaseProjectItem {
  projectId: string;
  title: string;
  description: string;
  category: string;
  previewImageUrl: string | null;
  remixCount: number;
  authorName: string;
  createdAt: string;
}

export async function GET(req: NextRequest) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ ok: true, data: [] });
  }
  await ensureEnterpriseSchema();

  const projectId = req.nextUrl.searchParams.get("projectId")?.trim();
  const db = getDb();

  if (projectId) {
    const [row] = await db
      .select({
        projectId: userProjects.vcaasProjectId,
        isPublic: userProjects.isPublic,
        visibility: userProjects.visibility,
        workspaceId: userProjects.workspaceId,
        category: userProjects.category,
        title: userProjects.title,
        description: userProjects.description,
        remixCount: userProjects.remixCount,
        previewImageUrl: userProjects.previewImageUrl,
      })
      .from(userProjects)
      .where(eq(userProjects.vcaasProjectId, projectId))
      .limit(1);

    if (!row) {
      return NextResponse.json({ ok: true, data: null });
    }

    if (!row.isPublic || row.visibility === "workspace") {
      const session = await getAuth().api.getSession({ headers: req.headers }).catch(() => null);
      const userId = session?.user?.id;
      if (!userId) {
        return NextResponse.json({ ok: true, data: null });
      }
      const access = await getProjectAccess(userId, projectId);
      if (!access.allowed) {
        return NextResponse.json({ ok: true, data: null });
      }
    }

    let workspaceInternalOnly = false;
    if (row.workspaceId) {
      const [ws] = await db
        .select({ internalPublishOnly: workspaces.internalPublishOnly })
        .from(workspaces)
        .where(eq(workspaces.id, row.workspaceId))
        .limit(1);
      workspaceInternalOnly = Boolean(ws?.internalPublishOnly);
    }

    return NextResponse.json({
      ok: true,
      data: {
        projectId: row.projectId,
        isPublic: row.isPublic,
        visibility: workspaceInternalOnly ? "workspace" : row.visibility,
        workspaceInternalOnly,
        category: row.category,
        title: row.title,
        description: row.description,
        remixCount: row.remixCount,
        previewImageUrl: row.previewImageUrl,
      },
    });
  }

  try {
    const rows = await db
      .select({
        projectId: userProjects.vcaasProjectId,
        title: userProjects.title,
        description: userProjects.description,
        category: userProjects.category,
        previewImageUrl: userProjects.previewImageUrl,
        remixCount: userProjects.remixCount,
        createdAt: userProjects.createdAt,
        authorName: user.name,
      })
      .from(userProjects)
      .leftJoin(user, eq(user.id, userProjects.userId))
      .where(and(eq(userProjects.isPublic, true), ne(userProjects.visibility, "workspace")))
      .orderBy(desc(userProjects.remixCount), desc(userProjects.createdAt))
      .limit(60);

    const items: ShowcaseProjectItem[] = rows.map((r) => ({
      projectId: r.projectId,
      title: r.title?.trim() || r.projectId,
      description: r.description?.trim() || "Published with HYPER AI PLATFORM",
      category: r.category?.trim() || "SaaS & Dashboards",
      previewImageUrl: r.previewImageUrl ?? null,
      remixCount: r.remixCount ?? 0,
      authorName: r.authorName?.split(/\s+/)[0] || "Creator",
      createdAt: r.createdAt.toISOString(),
    }));

    return NextResponse.json({ ok: true, data: items });
  } catch (err) {
    console.warn("[showcase] GET failed:", err);
    return NextResponse.json({ ok: true, data: [] });
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await resolveVcaasContext(req, { rateScope: "vcaas-write" });
  if (authFailed(auth)) return auth.response;

  const body = (await req.json().catch(() => null)) as {
    projectId?: string;
    isPublic?: boolean;
    visibility?: "public" | "workspace";
    category?: string;
    title?: string;
    description?: string;
    previewImageUrl?: string | null;
  } | null;

  const projectId = body?.projectId?.trim() || "";
  if (!isRoutableProjectSlug(projectId)) {
    return NextResponse.json({ ok: false, error: "Invalid project id" }, { status: 400 });
  }

  const outOfScope = await enforceProjectScope(auth.team, "PATCH", ["projects", projectId]);
  if (outOfScope) return outOfScope;

  const db = getDb();
  const [projRow] = await db
    .select({ workspaceId: userProjects.workspaceId })
    .from(userProjects)
    .where(eq(userProjects.vcaasProjectId, projectId))
    .limit(1);

  if (projRow?.workspaceId) {
    const [ws] = await db
      .select({ internalPublishOnly: workspaces.internalPublishOnly })
      .from(workspaces)
      .where(eq(workspaces.id, projRow.workspaceId))
      .limit(1);
    if (ws?.internalPublishOnly && (body?.isPublic === true || body?.visibility === "public")) {
      return NextResponse.json(
        {
          ok: false,
          error: "Workspace policy enforces internal-only publishing. Public Showcase and public visibility are blocked.",
          code: "FORBIDDEN",
        },
        { status: 403 }
      );
    }
  }

  if (body?.isPublic === true || body?.visibility === "public") {
    const gov = await evaluatePublishGovernance({
      projectId,
      userId: auth.team.userId,
      requestType: "public-publish",
      accountUserId: auth.ctx.accountUserId,
      ipAddress: auth.team.ipAddress,
    });
    if (!gov.allowed) {
      return NextResponse.json(
        {
          ok: false,
          error: gov.reason || "Public publishing blocked by Organization policy.",
          code: "POLICY_APPROVAL_REQUIRED",
          data: {
            approvalRequestId: gov.approvalRequestId ?? null,
            piiCount: gov.piiCount,
            criticalCount: gov.criticalCount,
          },
        },
        { status: 409 }
      );
    }
  }

  const updates: Partial<typeof userProjects.$inferInsert> = {};
  if (body?.visibility === "workspace" || body?.visibility === "public") {
    updates.visibility = body.visibility;
    if (body.visibility === "workspace") updates.isPublic = false;
  }
  if (typeof body?.isPublic === "boolean") {
    updates.isPublic = updates.visibility === "workspace" ? false : body.isPublic;
  }
  if (typeof body?.category === "string") updates.category = body.category.trim().slice(0, 60);
  if (typeof body?.title === "string") updates.title = body.title.trim().slice(0, 80);
  if (typeof body?.description === "string") updates.description = body.description.trim().slice(0, 400);
  if (body && "previewImageUrl" in body) updates.previewImageUrl = body.previewImageUrl ?? null;

  const [updated] = await db
    .update(userProjects)
    .set(updates)
    .where(eq(userProjects.vcaasProjectId, projectId))
    .returning({
      projectId: userProjects.vcaasProjectId,
      isPublic: userProjects.isPublic,
      visibility: userProjects.visibility,
      category: userProjects.category,
      title: userProjects.title,
      description: userProjects.description,
      remixCount: userProjects.remixCount,
    });

  await recordAuditLog({
    actorUserId: auth.team.userId,
    targetUserId: auth.team.userId,
    action: "showcase.update",
    resourceType: "vcaas_project",
    resourceId: projectId,
    ipAddress: auth.team.ipAddress,
    details: { isPublic: updated?.isPublic, category: updated?.category },
  });

  return NextResponse.json({ ok: true, data: updated ?? null });
}
