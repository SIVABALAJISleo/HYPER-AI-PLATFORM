import crypto from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/db";
import { scimGroupRoleMappings, user, workspaceMembers } from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import { grantInitialFreeCredits } from "@/lib/credits";
import { authenticateScimRequest, inferRoleFromGroupName } from "@/lib/scim-auth";

export const dynamic = "force-dynamic";

interface ScimMemberRef {
  value?: string;
  display?: string;
}

async function resolveScimMemberUserIds(members: ScimMemberRef[] | undefined): Promise<string[]> {
  if (!Array.isArray(members) || members.length === 0) return [];
  const db = getDb();
  const ids: string[] = [];

  for (const m of members) {
    const raw = (m.value || m.display || "").trim();
    if (!raw) continue;
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) {
      const normalized = raw.toLowerCase();
      let [u] = await db.select({ id: user.id }).from(user).where(eq(user.email, normalized)).limit(1);
      if (!u) {
        const newId = crypto.randomUUID();
        [u] = await db
          .insert(user)
          .values({
            id: newId,
            name: m.display?.trim() || normalized.split("@")[0],
            email: normalized,
            emailVerified: true,
            role: "user",
            banned: false,
          })
          .returning({ id: user.id });
        await grantInitialFreeCredits(newId).catch(() => {});
      }
      ids.push(u.id);
    } else {
      const [u] = await db.select({ id: user.id }).from(user).where(eq(user.id, raw)).limit(1);
      if (u) ids.push(u.id);
    }
  }
  return Array.from(new Set(ids));
}

async function syncGroupMembersRole(
  workspaceId: string,
  userIds: string[],
  mappedRole: "admin" | "editor" | "viewer"
): Promise<void> {
  if (userIds.length === 0) return;
  const db = getDb();
  for (const userId of userIds) {
    await db
      .insert(workspaceMembers)
      .values({ workspaceId, userId, role: mappedRole })
      .onConflictDoUpdate({
        target: [workspaceMembers.workspaceId, workspaceMembers.userId],
        set: { role: mappedRole },
      });
  }
}

export async function GET(req: NextRequest) {
  const scim = await authenticateScimRequest(req);
  if (scim.ok === false) return scim.response;

  const groups = await getDb()
    .select()
    .from(scimGroupRoleMappings)
    .where(eq(scimGroupRoleMappings.workspaceId, scim.workspaceId));

  return NextResponse.json({
    schemas: ["urn:ietf:params:scim:api:messages:2.0:ListResponse"],
    totalResults: groups.length,
    Resources: groups.map((g) => ({
      schemas: ["urn:ietf:params:scim:schemas:core:2.0:Group"],
      id: g.id,
      externalId: g.externalGroupId,
      displayName: g.displayName,
      mappedRole: g.mappedRole,
      members: (g.memberUserIdsJson || []).map((id) => ({ value: id })),
    })),
  });
}

export async function POST(req: NextRequest) {
  const scim = await authenticateScimRequest(req);
  if (scim.ok === false) return scim.response;

  const body = (await req.json().catch(() => null)) as {
    id?: string;
    externalId?: string;
    displayName?: string;
    role?: string;
    members?: ScimMemberRef[];
  } | null;

  const displayName = (body?.displayName || "").trim().slice(0, 120);
  if (!displayName) {
    return NextResponse.json({ detail: "SCIM Group displayName is required.", status: "400" }, { status: 400 });
  }

  const externalGroupId = (body?.externalId || body?.id || displayName).trim().slice(0, 160);
  const mappedRole = inferRoleFromGroupName(displayName, body?.role);
  const memberIds = await resolveScimMemberUserIds(body?.members);

  const db = getDb();
  const [group] = await db
    .insert(scimGroupRoleMappings)
    .values({
      workspaceId: scim.workspaceId,
      externalGroupId,
      displayName,
      mappedRole,
      memberUserIdsJson: memberIds,
    })
    .onConflictDoUpdate({
      target: [scimGroupRoleMappings.workspaceId, scimGroupRoleMappings.externalGroupId],
      set: {
        displayName,
        mappedRole,
        memberUserIdsJson: memberIds,
        updatedAt: new Date(),
      },
    })
    .returning();

  await syncGroupMembersRole(scim.workspaceId, memberIds, mappedRole);

  await recordAuditLog({
    actorUserId: scim.ownerUserId,
    action: "scim.group_synced",
    resourceType: "workspace",
    resourceId: scim.workspaceId,
    details: { workspaceId: scim.workspaceId, externalGroupId, displayName, mappedRole, memberCount: memberIds.length },
  });

  return NextResponse.json(
    {
      schemas: ["urn:ietf:params:scim:schemas:core:2.0:Group"],
      id: group.id,
      externalId: group.externalGroupId,
      displayName: group.displayName,
      mappedRole: group.mappedRole,
      members: memberIds.map((id) => ({ value: id })),
    },
    { status: 201 }
  );
}

export async function PATCH(req: NextRequest) {
  const scim = await authenticateScimRequest(req);
  if (scim.ok === false) return scim.response;

  const body = (await req.json().catch(() => null)) as {
    id?: string;
    externalId?: string;
    displayName?: string;
    role?: string;
    members?: ScimMemberRef[];
    Operations?: { op?: string; path?: string; value?: unknown }[];
  } | null;

  const idOrExt = (body?.id || body?.externalId || req.nextUrl.searchParams.get("id") || "").trim();
  if (!idOrExt) {
    return NextResponse.json({ detail: "Group id or externalId required", status: "400" }, { status: 400 });
  }

  const db = getDb();
  const existingRows = await db
    .select()
    .from(scimGroupRoleMappings)
    .where(eq(scimGroupRoleMappings.workspaceId, scim.workspaceId));
  const existing = existingRows.find((r) => r.id === idOrExt || r.externalGroupId === idOrExt);
  if (!existing) {
    return NextResponse.json({ detail: "SCIM Group not found", status: "404" }, { status: 404 });
  }

  let nextMembers = new Set<string>(existing.memberUserIdsJson || []);
  let nextRole = inferRoleFromGroupName(body?.displayName || existing.displayName, body?.role || existing.mappedRole);
  let nextDisplayName = body?.displayName?.trim() || existing.displayName;

  if (Array.isArray(body?.members)) {
    nextMembers = new Set(await resolveScimMemberUserIds(body.members));
  }

  if (Array.isArray(body?.Operations)) {
    for (const op of body.Operations) {
      const kind = (op.op || "").toLowerCase();
      if (op.path === "displayName" && typeof op.value === "string") {
        nextDisplayName = op.value.trim() || nextDisplayName;
        nextRole = inferRoleFromGroupName(nextDisplayName, body?.role);
      } else if (op.path === "members" || !op.path) {
        const list = Array.isArray(op.value)
          ? (op.value as ScimMemberRef[])
          : op.value && typeof op.value === "object"
          ? [op.value as ScimMemberRef]
          : [];
        const resolved = await resolveScimMemberUserIds(list);
        if (kind === "remove") {
          for (const uid of resolved) nextMembers.delete(uid);
        } else if (kind === "replace") {
          nextMembers = new Set(resolved);
        } else {
          for (const uid of resolved) nextMembers.add(uid);
        }
      }
    }
  }

  const finalMembers = Array.from(nextMembers);
  const removedMembers = (existing.memberUserIdsJson || []).filter((id) => !nextMembers.has(id));
  if (removedMembers.length > 0) {
    await db
      .delete(workspaceMembers)
      .where(and(eq(workspaceMembers.workspaceId, scim.workspaceId), inArray(workspaceMembers.userId, removedMembers)));
  }

  const [updated] = await db
    .update(scimGroupRoleMappings)
    .set({
      displayName: nextDisplayName,
      mappedRole: nextRole,
      memberUserIdsJson: finalMembers,
      updatedAt: new Date(),
    })
    .where(eq(scimGroupRoleMappings.id, existing.id))
    .returning();

  await syncGroupMembersRole(scim.workspaceId, finalMembers, nextRole);

  await recordAuditLog({
    actorUserId: scim.ownerUserId,
    action: "scim.group_synced",
    resourceType: "workspace",
    resourceId: scim.workspaceId,
    details: { workspaceId: scim.workspaceId, externalGroupId: existing.externalGroupId, mappedRole: nextRole, memberCount: finalMembers.length },
  });

  return NextResponse.json({
    schemas: ["urn:ietf:params:scim:schemas:core:2.0:Group"],
    id: updated.id,
    externalId: updated.externalGroupId,
    displayName: updated.displayName,
    mappedRole: updated.mappedRole,
    members: finalMembers.map((id) => ({ value: id })),
  });
}

export async function DELETE(req: NextRequest) {
  const scim = await authenticateScimRequest(req);
  if (scim.ok === false) return scim.response;

  const idOrExt = req.nextUrl.searchParams.get("id")?.trim() || "";
  if (!idOrExt) {
    return NextResponse.json({ detail: "Query parameter ?id= is required", status: "400" }, { status: 400 });
  }

  const db = getDb();
  const rows = await db.select().from(scimGroupRoleMappings).where(eq(scimGroupRoleMappings.workspaceId, scim.workspaceId));
  const target = rows.find((r) => r.id === idOrExt || r.externalGroupId === idOrExt);
  if (target) {
    await db.delete(scimGroupRoleMappings).where(eq(scimGroupRoleMappings.id, target.id));
  }
  return new NextResponse(null, { status: 204 });
}
