import { and, eq, gt, lt } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import {
  authFailed,
  enforceProjectScope,
  isRoutableProjectSlug,
  resolveVcaasContext,
} from "@/app/api/vcaas/_shared";
import { getDb } from "@/db";
import { projectPresence } from "@/db/schema";
import { canEditRole, getProjectAccess } from "@/lib/workspaces";

export const dynamic = "force-dynamic";

export interface ActiveEditorPresence {
  userId: string;
  userName: string;
  userRole: string;
  activeTab: string;
  isPrompting: boolean;
  isSelf: boolean;
  lastSeenAt: string;
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ projectId: string }> }
) {
  const { projectId } = await params;

  const auth = await resolveVcaasContext(req, { rateScope: "vcaas-read", skipRateLimit: true });
  if (authFailed(auth)) return auth.response;

  if (!isRoutableProjectSlug(projectId)) {
    return NextResponse.json({ ok: false, error: "Invalid project" }, { status: 404 });
  }

  const outOfScope = await enforceProjectScope(auth.team, "GET", ["projects", projectId]);
  if (outOfScope) return outOfScope;

  const body = (await req.json().catch(() => null)) as {
    activeTab?: string;
    isPrompting?: boolean;
  } | null;

  const access = await getProjectAccess(auth.team.userId, projectId);
  const currentRole = access.role || "editor";
  const activeTab = typeof body?.activeTab === "string" ? body.activeTab.slice(0, 32) : "preview";
  const isPrompting = Boolean(body?.isPrompting) && canEditRole(currentRole);

  const db = getDb();
  const now = new Date();
  const staleCutoff = new Date(now.getTime() - 45_000);

  await db
    .delete(projectPresence)
    .where(and(eq(projectPresence.vcaasProjectId, projectId), lt(projectPresence.lastSeenAt, staleCutoff)))
    .catch(() => {});

  await db
    .insert(projectPresence)
    .values({
      vcaasProjectId: projectId,
      userId: auth.team.userId,
      userName: auth.team.name,
      userRole: currentRole,
      activeTab,
      isPrompting,
      lastSeenAt: now,
    })
    .onConflictDoUpdate({
      target: [projectPresence.vcaasProjectId, projectPresence.userId],
      set: {
        userName: auth.team.name,
        userRole: currentRole,
        activeTab,
        isPrompting,
        lastSeenAt: now,
      },
    });

  const rows = await db
    .select()
    .from(projectPresence)
    .where(and(eq(projectPresence.vcaasProjectId, projectId), gt(projectPresence.lastSeenAt, staleCutoff)));

  const activeEditors: ActiveEditorPresence[] = rows.map((r) => ({
    userId: r.userId,
    userName: r.userName,
    userRole: r.userRole,
    activeTab: r.activeTab,
    isPrompting: r.isPrompting,
    isSelf: r.userId === auth.team.userId,
    lastSeenAt: r.lastSeenAt.toISOString(),
  }));

  const busyEditor = activeEditors.find((e) => !e.isSelf && e.isPrompting) ?? null;

  return NextResponse.json({
    ok: true,
    data: {
      currentRole,
      canEdit: canEditRole(currentRole),
      activeEditors,
      busyEditor,
    },
  });
}
