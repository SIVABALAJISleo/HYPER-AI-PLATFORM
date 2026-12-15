import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/db";
import { scimGroupRoleMappings, user, workspaceMembers } from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import { grantInitialFreeCredits } from "@/lib/credits";
import { authenticateScimRequest } from "@/lib/scim-auth";
import { resolveWorkspaceRoleFromGroups } from "@/lib/sso-session";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const scim = await authenticateScimRequest(req);
  if (scim.ok === false) return scim.response;

  const db = getDb();
  const [members, groupRows] = await Promise.all([
    db
      .select({
        userId: user.id,
        email: user.email,
        name: user.name,
        banned: user.banned,
        role: workspaceMembers.role,
      })
      .from(workspaceMembers)
      .innerJoin(user, eq(user.id, workspaceMembers.userId))
      .where(eq(workspaceMembers.workspaceId, scim.workspaceId)),
    db.select().from(scimGroupRoleMappings).where(eq(scimGroupRoleMappings.workspaceId, scim.workspaceId)),
  ]);

  return NextResponse.json({
    schemas: ["urn:ietf:params:scim:api:messages:2.0:ListResponse"],
    totalResults: members.length,
    Resources: members.map((m) => ({
      schemas: ["urn:ietf:params:scim:schemas:core:2.0:User"],
      id: m.userId,
      userName: m.email,
      displayName: m.name,
      active: !m.banned,
      emails: [{ value: m.email, primary: true }],
      roles: [{ value: m.role }],
      groups: groupRows
        .filter((g) => (g.memberUserIdsJson || []).includes(m.userId))
        .map((g) => ({ value: g.externalGroupId, display: g.displayName })),
    })),
  });
}

export async function POST(req: NextRequest) {
  const scim = await authenticateScimRequest(req);
  if (scim.ok === false) return scim.response;

  const body = (await req.json().catch(() => null)) as {
    userName?: string;
    displayName?: string;
    emails?: { value?: string }[];
    role?: string;
    groups?: { value?: string; display?: string }[];
  } | null;

  const email = (body?.userName || body?.emails?.[0]?.value || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ detail: "Valid SCIM userName or email required", status: "400" }, { status: 400 });
  }

  const displayName = (body?.displayName || email.split("@")[0] || "Enterprise User").trim().slice(0, 80);
  const incomingGroups = Array.isArray(body?.groups)
    ? body.groups.map((g) => (g.display || g.value || "").trim()).filter(Boolean)
    : [];
  const baseRole = body?.role === "admin" || body?.role === "viewer" ? body.role : "editor";
  const role =
    incomingGroups.length > 0
      ? await resolveWorkspaceRoleFromGroups(scim.workspaceId, incomingGroups, baseRole)
      : baseRole;

  const db = getDb();
  let [targetUser] = await db.select().from(user).where(eq(user.email, email)).limit(1);
  if (!targetUser) {
    const newId = crypto.randomUUID();
    [targetUser] = await db
      .insert(user)
      .values({
        id: newId,
        name: displayName,
        email,
        emailVerified: true,
        role: "user",
        banned: false,
      })
      .returning();
    await grantInitialFreeCredits(newId).catch(() => {});
  }

  await db
    .insert(workspaceMembers)
    .values({
      workspaceId: scim.workspaceId,
      userId: targetUser.id,
      role,
    })
    .onConflictDoUpdate({
      target: [workspaceMembers.workspaceId, workspaceMembers.userId],
      set: { role },
    });

  await recordAuditLog({
    actorUserId: scim.ownerUserId,
    targetUserId: targetUser.id,
    action: "scim.user_provisioned",
    resourceType: "workspace",
    resourceId: scim.workspaceId,
    details: { workspaceId: scim.workspaceId, email, role, groups: incomingGroups },
  });

  return NextResponse.json(
    {
      schemas: ["urn:ietf:params:scim:schemas:core:2.0:User"],
      id: targetUser.id,
      userName: targetUser.email,
      displayName: targetUser.name,
      active: !targetUser.banned,
      emails: [{ value: targetUser.email, primary: true }],
      roles: [{ value: role }],
    },
    { status: 201 }
  );
}

export async function PATCH(req: NextRequest) {
  const scim = await authenticateScimRequest(req);
  if (scim.ok === false) return scim.response;

  const body = (await req.json().catch(() => null)) as {
    id?: string;
    active?: boolean;
    role?: string;
    groups?: { value?: string; display?: string }[];
  } | null;

  const userId = body?.id?.trim() || req.nextUrl.searchParams.get("id")?.trim() || "";
  if (!userId) {
    return NextResponse.json({ detail: "User id required", status: "400" }, { status: 400 });
  }

  const db = getDb();
  if (body?.active === false) {
    await db
      .delete(workspaceMembers)
      .where(and(eq(workspaceMembers.workspaceId, scim.workspaceId), eq(workspaceMembers.userId, userId)));
  } else {
    const incomingGroups = Array.isArray(body?.groups)
      ? body.groups.map((g) => (g.display || g.value || "").trim()).filter(Boolean)
      : [];
    const explicitRole = body?.role === "admin" || body?.role === "editor" || body?.role === "viewer" ? body.role : undefined;
    const nextRole =
      incomingGroups.length > 0
        ? await resolveWorkspaceRoleFromGroups(scim.workspaceId, incomingGroups, explicitRole ?? "editor")
        : explicitRole;

    if (nextRole) {
      await db
        .update(workspaceMembers)
        .set({ role: nextRole })
        .where(and(eq(workspaceMembers.workspaceId, scim.workspaceId), eq(workspaceMembers.userId, userId)));
    }
  }

  return NextResponse.json({ ok: true, id: userId, active: body?.active !== false });
}

export async function DELETE(req: NextRequest) {
  const scim = await authenticateScimRequest(req);
  if (scim.ok === false) return scim.response;

  const userId = req.nextUrl.searchParams.get("id")?.trim() || "";
  if (!userId) {
    return NextResponse.json({ detail: "Query parameter ?id= is required", status: "400" }, { status: 400 });
  }

  await getDb()
    .delete(workspaceMembers)
    .where(and(eq(workspaceMembers.workspaceId, scim.workspaceId), eq(workspaceMembers.userId, userId)));

  return new NextResponse(null, { status: 204 });
}
