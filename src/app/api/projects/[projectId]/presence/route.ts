import { and, eq, gt, lt, sql } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import {
  authFailed,
  enforceProjectScope,
  isRoutableProjectSlug,
  resolveVcaasContext,
} from "@/app/api/vcaas/_shared";
import { getDb } from "@/db";
import { projectCollabDrafts, projectPresence } from "@/db/schema";
import type { ActiveEditorPresence, RemoteDraftEntry } from "@/lib/collab-types";
import { canEditRole, getProjectAccess } from "@/lib/workspaces";

export const dynamic = "force-dynamic";
export type { ActiveEditorPresence };

const CURSOR_PALETTE = ["#2563eb", "#9333ea", "#059669", "#d97706", "#e11d48", "#0891b2"];
const DRAFT_TTL_MS = 120_000;

function pickCursorColor(userId: string): string {
  let hash = 0;
  for (let i = 0; i < userId.length; i++) {
    hash = (hash * 31 + userId.charCodeAt(i)) >>> 0;
  }
  return CURSOR_PALETTE[hash % CURSOR_PALETTE.length];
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
    clientTabId?: string | null;
    activeTab?: string;
    isPrompting?: boolean;
    activeFile?: string | null;
    cursorLine?: number | null;
    cursorColumn?: number | null;
    selectionEndLine?: number | null;
    selectionEndColumn?: number | null;
    liveDraft?: { path?: string; content?: string; isSaved?: boolean } | null;
  } | null;

  const access = await getProjectAccess(auth.team.userId, projectId);
  const currentRole = access.role || "editor";
  const canEdit = canEditRole(currentRole);
  const clientTabId = typeof body?.clientTabId === "string" ? body.clientTabId.trim().slice(0, 80) : null;
  const activeTab = typeof body?.activeTab === "string" ? body.activeTab.slice(0, 32) : "preview";
  const isPrompting = Boolean(body?.isPrompting) && canEdit;
  const activeFile = typeof body?.activeFile === "string" ? body.activeFile.slice(0, 260) : null;
  const toPosInt = (v: unknown) =>
    typeof v === "number" && Number.isFinite(v) && v >= 1 ? Math.min(Math.trunc(v), 50_000) : null;

  const cursorLine = activeTab === "code" ? toPosInt(body?.cursorLine) : null;
  const cursorColumn = activeTab === "code" ? toPosInt(body?.cursorColumn) : null;
  const selectionEndLine = activeTab === "code" ? toPosInt(body?.selectionEndLine) : null;
  const selectionEndColumn = activeTab === "code" ? toPosInt(body?.selectionEndColumn) : null;
  const cursorColor = pickCursorColor(auth.team.userId);

  const db = getDb();
  const now = new Date();
  const staleCutoff = new Date(now.getTime() - 30_000);
  const draftCutoff = new Date(now.getTime() - DRAFT_TTL_MS);

  // Persist collaborative code drafts & saved file signals in Postgres so multi-tab and multi-container sync works reliably.
  if (canEdit && body?.liveDraft?.path && typeof body.liveDraft.content === "string" && body.liveDraft.content.length <= 250_000) {
    const cleanPath = body.liveDraft.path.slice(0, 260);
    const isSaved = Boolean(body.liveDraft.isSaved);
    await db
      .insert(projectCollabDrafts)
      .values({
        vcaasProjectId: projectId,
        path: cleanPath,
        content: body.liveDraft.content,
        authorUserId: auth.team.userId,
        authorTabId: clientTabId,
        authorName: auth.team.name,
        savedRevision: isSaved ? 1 : 0,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [projectCollabDrafts.vcaasProjectId, projectCollabDrafts.path],
        set: {
          content: body.liveDraft.content,
          authorUserId: auth.team.userId,
          authorTabId: clientTabId,
          authorName: auth.team.name,
          savedRevision: isSaved
            ? sql`${projectCollabDrafts.savedRevision} + 1`
            : projectCollabDrafts.savedRevision,
          updatedAt: now,
        },
      });
  }

  await Promise.all([
    db
      .delete(projectPresence)
      .where(and(eq(projectPresence.vcaasProjectId, projectId), lt(projectPresence.lastSeenAt, staleCutoff)))
      .catch(() => {}),
    db
      .delete(projectCollabDrafts)
      .where(and(eq(projectCollabDrafts.vcaasProjectId, projectId), lt(projectCollabDrafts.updatedAt, draftCutoff)))
      .catch(() => {}),
  ]);

  await db
    .insert(projectPresence)
    .values({
      vcaasProjectId: projectId,
      userId: auth.team.userId,
      userName: auth.team.name,
      userRole: currentRole,
      activeTab,
      activeTabId: clientTabId,
      activeFile,
      cursorLine,
      cursorColumn,
      selectionEndLine,
      selectionEndColumn,
      cursorColor,
      isPrompting,
      lastSeenAt: now,
    })
    .onConflictDoUpdate({
      target: [projectPresence.vcaasProjectId, projectPresence.userId],
      set: {
        userName: auth.team.name,
        userRole: currentRole,
        activeTab,
        activeTabId: clientTabId,
        activeFile,
        cursorLine,
        cursorColumn,
        selectionEndLine,
        selectionEndColumn,
        cursorColor,
        isPrompting,
        lastSeenAt: now,
      },
    });

  const [rows, draftRows] = await Promise.all([
    db
      .select()
      .from(projectPresence)
      .where(and(eq(projectPresence.vcaasProjectId, projectId), gt(projectPresence.lastSeenAt, staleCutoff))),
    db
      .select()
      .from(projectCollabDrafts)
      .where(and(eq(projectCollabDrafts.vcaasProjectId, projectId), gt(projectCollabDrafts.updatedAt, draftCutoff))),
  ]);

  const activeEditors: ActiveEditorPresence[] = rows.map((r) => ({
    userId: r.userId,
    userName: r.userName,
    userRole: r.userRole,
    activeTab: r.activeTab,
    activeTabId: r.activeTabId ?? null,
    activeFile: r.activeFile ?? null,
    cursorLine: r.cursorLine ?? null,
    cursorColumn: r.cursorColumn ?? null,
    selectionEndLine: r.selectionEndLine ?? null,
    selectionEndColumn: r.selectionEndColumn ?? null,
    cursorColor: r.cursorColor || pickCursorColor(r.userId),
    isPrompting: r.isPrompting,
    isSelf: r.userId === auth.team.userId,
    lastSeenAt: r.lastSeenAt.toISOString(),
  }));

  const remoteDrafts: RemoteDraftEntry[] = draftRows
    .filter((d) => {
      if (clientTabId && d.authorTabId) {
        return d.authorTabId !== clientTabId;
      }
      return d.authorUserId !== auth.team.userId;
    })
    .map((d) => ({
      path: d.path,
      content: d.content,
      authorUserId: d.authorUserId,
      authorTabId: d.authorTabId ?? null,
      authorName: d.authorName,
      savedRevision: d.savedRevision,
      updatedAt: d.updatedAt.getTime(),
    }));

  const busyEditor = activeEditors.find((e) => !e.isSelf && e.isPrompting) ?? null;

  return NextResponse.json({
    ok: true,
    data: {
      currentRole,
      canEdit,
      activeEditors,
      busyEditor,
      remoteDrafts,
    },
  });
}
