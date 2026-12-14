import crypto from "node:crypto";
import { and, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { getDb, isDatabaseConfigured } from "@/db";
import { user, userProjects, workspaceInvites, workspaceMembers, workspaces } from "@/db/schema";

export type WorkspaceRole = "owner" | "admin" | "editor" | "viewer";

export const ACTIVE_WORKSPACE_COOKIE = "hyper_workspace_id";

const PERSONAL_CACHE_TTL_MS = 5 * 60_000;
const personalWorkspaceCache = new Map<string, { workspaceId: string; at: number }>();

export function canEditRole(role: string | null | undefined): boolean {
  return role === "owner" || role === "admin" || role === "editor";
}

export function canAdminWorkspaceRole(role: string | null | undefined): boolean {
  return role === "owner" || role === "admin";
}

export function readCookieFromHeaders(reqHeaders: Headers, cookieName: string): string | null {
  const headerOverride = reqHeaders.get("x-workspace-id")?.trim();
  if (cookieName === ACTIVE_WORKSPACE_COOKIE && headerOverride) {
    return headerOverride;
  }
  const raw = reqHeaders.get("cookie") || "";
  if (!raw) return null;
  for (const part of raw.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === cookieName) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

/**
 * Ensures the user has a Personal Workspace, migrates any legacy un-workspaced
 * projects into it, and auto-accepts any pending email invitations.
 */
export async function ensurePersonalWorkspace(
  userId: string,
  userName?: string | null,
  userEmail?: string | null
): Promise<string> {
  if (!isDatabaseConfigured()) return "";

  const cached = personalWorkspaceCache.get(userId);
  if (cached && Date.now() - cached.at < PERSONAL_CACHE_TTL_MS) {
    return cached.workspaceId;
  }

  const db = getDb();

  // Check if user already owns/belongs to a personal workspace
  const existingOwned = await db
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(eq(workspaces.ownerUserId, userId))
    .limit(1);

  let personalId = existingOwned[0]?.id;

  if (!personalId) {
    const slugBase = `ws-${userId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 12).toLowerCase() || "user"}-${crypto
      .randomBytes(3)
      .toString("hex")}`;
    const displayName = userName?.trim()
      ? `${userName.trim().split(/\s+/)[0]}'s Workspace`
      : "Personal Workspace";

    const [created] = await db
      .insert(workspaces)
      .values({
        name: displayName,
        slug: slugBase,
        ownerUserId: userId,
        plan: "free",
      })
      .returning({ id: workspaces.id });

    personalId = created.id;
    await db
      .insert(workspaceMembers)
      .values({
        workspaceId: personalId,
        userId,
        role: "owner",
      })
      .onConflictDoNothing();
  } else {
    await db
      .insert(workspaceMembers)
      .values({
        workspaceId: personalId,
        userId,
        role: "owner",
      })
      .onConflictDoNothing();
  }

  // Migrate any legacy projects created without workspaceId into caller's Personal Workspace
  await db
    .update(userProjects)
    .set({ workspaceId: personalId })
    .where(and(eq(userProjects.userId, userId), isNull(userProjects.workspaceId)));

  // Auto-accept pending email invites matching verified email
  if (userEmail) {
    const normalizedEmail = userEmail.trim().toLowerCase();
    const pendingInvites = await db
      .select()
      .from(workspaceInvites)
      .where(
        and(
          eq(workspaceInvites.email, normalizedEmail),
          isNull(workspaceInvites.acceptedAt),
          gt(workspaceInvites.expiresAt, new Date())
        )
      );

    for (const inv of pendingInvites) {
      await db
        .insert(workspaceMembers)
        .values({
          workspaceId: inv.workspaceId,
          userId,
          role: inv.role,
        })
        .onConflictDoNothing();
      await db
        .update(workspaceInvites)
        .set({ acceptedAt: new Date() })
        .where(eq(workspaceInvites.id, inv.id));
    }
  }

  personalWorkspaceCache.set(userId, { workspaceId: personalId, at: Date.now() });
  return personalId;
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  plan: string;
  role: WorkspaceRole;
  ownerUserId: string;
  memberCount: number;
}

export async function listUserWorkspaces(userId: string): Promise<WorkspaceSummary[]> {
  const db = getDb();
  const rows = await db
    .select({
      id: workspaces.id,
      name: workspaces.name,
      slug: workspaces.slug,
      plan: workspaces.plan,
      role: workspaceMembers.role,
      ownerUserId: workspaces.ownerUserId,
    })
    .from(workspaceMembers)
    .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
    .where(eq(workspaceMembers.userId, userId));

  if (rows.length === 0) return [];

  const wsIds = rows.map((r) => r.id);
  const counts = await db
    .select({
      workspaceId: workspaceMembers.workspaceId,
      count: sql<number>`count(*)::int`,
    })
    .from(workspaceMembers)
    .where(inArray(workspaceMembers.workspaceId, wsIds))
    .groupBy(workspaceMembers.workspaceId);

  const countMap = new Map(counts.map((c) => [c.workspaceId, c.count]));
  return rows.map((r) => ({
    ...r,
    role: (r.role as WorkspaceRole) || "editor",
    memberCount: countMap.get(r.id) ?? 1,
  }));
}

export async function getActiveWorkspaceId(
  userId: string,
  reqHeaders?: Headers,
  personalFallback?: string
): Promise<string | null> {
  const requested = reqHeaders ? readCookieFromHeaders(reqHeaders, ACTIVE_WORKSPACE_COOKIE) : null;
  if (requested) {
    const [member] = await getDb()
      .select({ workspaceId: workspaceMembers.workspaceId })
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.workspaceId, requested), eq(workspaceMembers.userId, userId)))
      .limit(1);
    if (member) return member.workspaceId;
  }
  return personalFallback ?? (await ensurePersonalWorkspace(userId));
}

export async function getProjectAccess(
  userId: string,
  vcaasProjectId: string
): Promise<{ allowed: boolean; role: WorkspaceRole | null; workspaceId: string | null }> {
  const db = getDb();
  const [proj] = await db
    .select({
      userId: userProjects.userId,
      workspaceId: userProjects.workspaceId,
    })
    .from(userProjects)
    .where(eq(userProjects.vcaasProjectId, vcaasProjectId))
    .limit(1);

  if (!proj) {
    return { allowed: false, role: null, workspaceId: null };
  }

  if (proj.workspaceId) {
    const [member] = await db
      .select({ role: workspaceMembers.role })
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.workspaceId, proj.workspaceId), eq(workspaceMembers.userId, userId)))
      .limit(1);
    if (member) {
      return {
        allowed: true,
        role: (member.role as WorkspaceRole) || "editor",
        workspaceId: proj.workspaceId,
      };
    }
  }

  if (proj.userId === userId) {
    return { allowed: true, role: "owner", workspaceId: proj.workspaceId ?? null };
  }

  return { allowed: false, role: null, workspaceId: null };
}

export async function listWorkspaceMembersDetailed(workspaceId: string) {
  const db = getDb();
  return db
    .select({
      id: workspaceMembers.id,
      userId: workspaceMembers.userId,
      role: workspaceMembers.role,
      name: user.name,
      email: user.email,
      createdAt: workspaceMembers.createdAt,
    })
    .from(workspaceMembers)
    .innerJoin(user, eq(user.id, workspaceMembers.userId))
    .where(eq(workspaceMembers.workspaceId, workspaceId));
}
