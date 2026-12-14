import { desc, eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { authFailed, enforceProjectScope, isRoutableProjectSlug, resolveVcaasContext } from "@/app/api/vcaas/_shared";
import { getDb, isDatabaseConfigured } from "@/db";
import { user, userProjects } from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import { getAuth } from "@/lib/auth";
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

  const projectId = req.nextUrl.searchParams.get("projectId")?.trim();
  const db = getDb();

  if (projectId) {
    const [row] = await db
      .select({
        projectId: userProjects.vcaasProjectId,
        isPublic: userProjects.isPublic,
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

    if (!row.isPublic) {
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

    return NextResponse.json({ ok: true, data: row });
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
      .where(eq(userProjects.isPublic, true))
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

  const updates: Partial<typeof userProjects.$inferInsert> = {};
  if (typeof body?.isPublic === "boolean") updates.isPublic = body.isPublic;
  if (typeof body?.category === "string") updates.category = body.category.trim().slice(0, 60);
  if (typeof body?.title === "string") updates.title = body.title.trim().slice(0, 80);
  if (typeof body?.description === "string") updates.description = body.description.trim().slice(0, 400);
  if (body && "previewImageUrl" in body) updates.previewImageUrl = body.previewImageUrl ?? null;

  const db = getDb();
  const [updated] = await db
    .update(userProjects)
    .set(updates)
    .where(eq(userProjects.vcaasProjectId, projectId))
    .returning({
      projectId: userProjects.vcaasProjectId,
      isPublic: userProjects.isPublic,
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
