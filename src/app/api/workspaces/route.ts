import crypto from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { authFailed, resolveVcaasContext } from "@/app/api/vcaas/_shared";
import { getDb } from "@/db";
import { workspaceInvites, workspaceMembers, workspaces } from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import {
  ACTIVE_WORKSPACE_COOKIE,
  canAdminWorkspaceRole,
  listUserWorkspaces,
  listWorkspaceMembersDetailed,
  type WorkspaceRole,
} from "@/lib/workspaces";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await resolveVcaasContext(req, { rateScope: "vcaas-read" });
  if (authFailed(auth)) return auth.response;

  const list = await listUserWorkspaces(auth.team.userId);
  const requestedId =
    req.nextUrl.searchParams.get("workspaceId")?.trim() || auth.team.activeWorkspaceId || list[0]?.id || null;

  const active = list.find((w) => w.id === requestedId) || list[0] || null;
  const members = active ? await listWorkspaceMembersDetailed(active.id) : [];

  const pendingInvites =
    active && canAdminWorkspaceRole(active.role)
      ? await getDb()
          .select({
            id: workspaceInvites.id,
            email: workspaceInvites.email,
            role: workspaceInvites.role,
            token: workspaceInvites.token,
            expiresAt: workspaceInvites.expiresAt,
          })
          .from(workspaceInvites)
          .where(
            and(
              eq(workspaceInvites.workspaceId, active.id),
              isNull(workspaceInvites.acceptedAt),
              gt(workspaceInvites.expiresAt, new Date())
            )
          )
      : [];

  return NextResponse.json({
    ok: true,
    data: {
      activeWorkspaceId: active?.id ?? null,
      workspaces: list,
      members,
      pendingInvites,
    },
  });
}

export async function POST(req: NextRequest) {
  const auth = await resolveVcaasContext(req, { rateScope: "vcaas-write" });
  if (authFailed(auth)) return auth.response;

  const body = (await req.json().catch(() => null)) as {
    action?: "create" | "switch" | "updateRole" | "removeMember";
    name?: string;
    workspaceId?: string;
    memberUserId?: string;
    role?: WorkspaceRole;
  } | null;

  const action = body?.action;
  const db = getDb();

  if (action === "create") {
    const name = body?.name?.trim().slice(0, 60);
    if (!name || name.length < 2) {
      return NextResponse.json({ ok: false, error: "Workspace name must be at least 2 characters." }, { status: 400 });
    }
    const slug = `${name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 24) || "team"}-${crypto.randomBytes(3).toString("hex")}`;

    const [created] = await db
      .insert(workspaces)
      .values({
        name,
        slug,
        ownerUserId: auth.team.userId,
        plan: "pro",
      })
      .returning();

    await db.insert(workspaceMembers).values({
      workspaceId: created.id,
      userId: auth.team.userId,
      role: "owner",
    });

    await recordAuditLog({
      actorUserId: auth.team.userId,
      targetUserId: auth.team.userId,
      action: "workspace.create",
      resourceType: "workspace",
      resourceId: created.id,
      ipAddress: auth.team.ipAddress,
      details: { name },
    });

    const res = NextResponse.json({ ok: true, data: { workspaceId: created.id, name: created.name } });
    res.cookies.set(ACTIVE_WORKSPACE_COOKIE, created.id, { path: "/", sameSite: "lax", httpOnly: false, maxAge: 60 * 60 * 24 * 30 });
    return res;
  }

  if (action === "switch") {
    const workspaceId = body?.workspaceId?.trim();
    if (!workspaceId) {
      return NextResponse.json({ ok: false, error: "workspaceId is required." }, { status: 400 });
    }
    const [member] = await db
      .select({ workspaceId: workspaceMembers.workspaceId })
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, auth.team.userId)))
      .limit(1);

    if (!member) {
      return NextResponse.json({ ok: false, error: "Not a member of that workspace." }, { status: 403 });
    }

    const res = NextResponse.json({ ok: true, data: { activeWorkspaceId: workspaceId } });
    res.cookies.set(ACTIVE_WORKSPACE_COOKIE, workspaceId, { path: "/", sameSite: "lax", httpOnly: false, maxAge: 60 * 60 * 24 * 30 });
    return res;
  }

  if (action === "updateRole" || action === "removeMember") {
    const workspaceId = body?.workspaceId?.trim();
    const memberUserId = body?.memberUserId?.trim();
    if (!workspaceId || !memberUserId) {
      return NextResponse.json({ ok: false, error: "workspaceId and memberUserId are required." }, { status: 400 });
    }

    const [actor] = await db
      .select({ role: workspaceMembers.role })
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, auth.team.userId)))
      .limit(1);

    if (!actor || !canAdminWorkspaceRole(actor.role)) {
      return NextResponse.json({ ok: false, error: "Only workspace owners/admins can manage members." }, { status: 403 });
    }

    const [target] = await db
      .select({ role: workspaceMembers.role })
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, memberUserId)))
      .limit(1);

    if (!target) {
      return NextResponse.json({ ok: false, error: "Member not found." }, { status: 404 });
    }
    if (target.role === "owner") {
      return NextResponse.json({ ok: false, error: "Workspace owner role cannot be modified here." }, { status: 400 });
    }

    if (action === "removeMember") {
      await db
        .delete(workspaceMembers)
        .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, memberUserId)));
      return NextResponse.json({ ok: true, data: { removed: memberUserId } });
    }

    const nextRole = body?.role;
    if (nextRole !== "admin" && nextRole !== "editor" && nextRole !== "viewer") {
      return NextResponse.json({ ok: false, error: "Role must be admin, editor, or viewer." }, { status: 400 });
    }

    await db
      .update(workspaceMembers)
      .set({ role: nextRole })
      .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, memberUserId)));

    return NextResponse.json({ ok: true, data: { memberUserId, role: nextRole } });
  }

  return NextResponse.json({ ok: false, error: "Unsupported action." }, { status: 400 });
}
