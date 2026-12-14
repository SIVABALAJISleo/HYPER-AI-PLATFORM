import crypto from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { authFailed, resolveVcaasContext } from "@/app/api/vcaas/_shared";
import { getDb } from "@/db";
import { user, workspaceInvites, workspaceMembers, workspaces } from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import { ACTIVE_WORKSPACE_COOKIE, canAdminWorkspaceRole } from "@/lib/workspaces";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const auth = await resolveVcaasContext(req, { rateScope: "vcaas-write" });
  if (authFailed(auth)) return auth.response;

  const body = (await req.json().catch(() => null)) as {
    workspaceId?: string;
    email?: string;
    role?: string;
  } | null;

  const workspaceId = body?.workspaceId?.trim() || auth.team.activeWorkspaceId || "";
  const email = body?.email?.trim().toLowerCase() || "";
  const role = body?.role === "admin" || body?.role === "viewer" ? body.role : "editor";

  if (!workspaceId || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ ok: false, error: "Valid workspaceId and email are required." }, { status: 400 });
  }

  const db = getDb();
  const [actor] = await db
    .select({ role: workspaceMembers.role })
    .from(workspaceMembers)
    .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, auth.team.userId)))
    .limit(1);

  if (!actor || !canAdminWorkspaceRole(actor.role)) {
    return NextResponse.json({ ok: false, error: "Only workspace owners/admins can send invites." }, { status: 403 });
  }

  // If user already exists, attach them immediately as well as recording audit trail
  const [existingUser] = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, email))
    .limit(1);

  if (existingUser) {
    await db
      .insert(workspaceMembers)
      .values({ workspaceId, userId: existingUser.id, role })
      .onConflictDoNothing();
    await recordAuditLog({
      actorUserId: auth.team.userId,
      targetUserId: existingUser.id,
      action: "workspace.member_added",
      resourceType: "workspace",
      resourceId: workspaceId,
      ipAddress: auth.team.ipAddress,
      details: { email, role },
    });
    return NextResponse.json({
      ok: true,
      data: {
        status: "added",
        email,
        role,
        inviteUrl: `${req.nextUrl.origin}/`,
      },
    });
  }

  const token = crypto.randomBytes(18).toString("hex");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  await db.insert(workspaceInvites).values({
    workspaceId,
    email,
    role,
    token,
    invitedByUserId: auth.team.userId,
    expiresAt,
  });

  const inviteUrl = `${req.nextUrl.origin}/?invite=${encodeURIComponent(token)}`;

  const [ws] = await db
    .select({ name: workspaces.name })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .limit(1);

  if (process.env.RESEND_API_KEY) {
    try {
      const { Resend } = await import("resend");
      const resend = new Resend(process.env.RESEND_API_KEY);
      await resend.emails.send({
        from: process.env.EMAIL_FROM || "noreply@hyper-ai-platform.app",
        to: email,
        subject: `Invitation to join ${ws?.name || "HYPER Workspace"}`,
        text: `You have been invited as ${role} to ${ws?.name || "a workspace"} on HYPER AI PLATFORM. Open this link after signing in: ${inviteUrl}`,
      });
    } catch {
      // Non-fatal if email delivery isn't configured for arbitrary domains
    }
  }

  return NextResponse.json({
    ok: true,
    data: {
      status: "invited",
      email,
      role,
      token,
      inviteUrl,
    },
  });
}

export async function PUT(req: NextRequest) {
  const auth = await resolveVcaasContext(req, { rateScope: "vcaas-write" });
  if (authFailed(auth)) return auth.response;

  const body = (await req.json().catch(() => null)) as { token?: string } | null;
  const token = body?.token?.trim() || "";
  if (!token) {
    return NextResponse.json({ ok: false, error: "Invite token is required." }, { status: 400 });
  }

  const db = getDb();
  const [invite] = await db
    .select()
    .from(workspaceInvites)
    .where(
      and(
        eq(workspaceInvites.token, token),
        isNull(workspaceInvites.acceptedAt),
        gt(workspaceInvites.expiresAt, new Date())
      )
    )
    .limit(1);

  if (!invite) {
    return NextResponse.json({ ok: false, error: "Invite is invalid or expired." }, { status: 404 });
  }

  await db
    .insert(workspaceMembers)
    .values({
      workspaceId: invite.workspaceId,
      userId: auth.team.userId,
      role: invite.role,
    })
    .onConflictDoNothing();

  await db
    .update(workspaceInvites)
    .set({ acceptedAt: new Date() })
    .where(eq(workspaceInvites.id, invite.id));

  const res = NextResponse.json({ ok: true, data: { workspaceId: invite.workspaceId, role: invite.role } });
  res.cookies.set(ACTIVE_WORKSPACE_COOKIE, invite.workspaceId, {
    path: "/",
    sameSite: "lax",
    httpOnly: false,
    maxAge: 60 * 60 * 24 * 30,
  });
  return res;
}
