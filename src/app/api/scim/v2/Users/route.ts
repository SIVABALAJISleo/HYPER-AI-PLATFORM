import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { getDb, isDatabaseConfigured } from "@/db";
import { ensureEnterpriseSchema } from "@/db/ensure-enterprise";
import { user, workspaceMembers, workspaces } from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import { grantInitialFreeCredits } from "@/lib/credits";

export const dynamic = "force-dynamic";

async function authenticateScimRequest(req: NextRequest): Promise<{
  ok: true;
  workspaceId: string;
  ownerUserId: string;
} | { ok: false; response: NextResponse }> {
  if (!isDatabaseConfigured()) {
    return { ok: false, response: NextResponse.json({ detail: "Database not configured" }, { status: 503 }) };
  }
  await ensureEnterpriseSchema();

  const authHeader = req.headers.get("authorization") || "";
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  const rawToken = match?.[1]?.trim() || "";
  if (!rawToken) {
    return {
      ok: false,
      response: NextResponse.json({ schemas: ["urn:ietf:params:scim:api:messages:2.0:Error"], detail: "Missing Bearer token", status: "401" }, { status: 401 }),
    };
  }

  const hash = crypto.createHash("sha256").update(rawToken).digest("hex");
  const [ws] = await getDb()
    .select({ id: workspaces.id, ownerUserId: workspaces.ownerUserId })
    .from(workspaces)
    .where(and(eq(workspaces.scimEnabled, true), eq(workspaces.scimTokenHash, hash)))
    .limit(1);

  if (!ws) {
    return {
      ok: false,
      response: NextResponse.json({ schemas: ["urn:ietf:params:scim:api:messages:2.0:Error"], detail: "Invalid or revoked SCIM token", status: "401" }, { status: 401 }),
    };
  }

  return { ok: true, workspaceId: ws.id, ownerUserId: ws.ownerUserId };
}

export async function GET(req: NextRequest) {
  const scim = await authenticateScimRequest(req);
  if (scim.ok === false) return scim.response;

  const members = await getDb()
    .select({
      userId: user.id,
      email: user.email,
      name: user.name,
      banned: user.banned,
      role: workspaceMembers.role,
    })
    .from(workspaceMembers)
    .innerJoin(user, eq(user.id, workspaceMembers.userId))
    .where(eq(workspaceMembers.workspaceId, scim.workspaceId));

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
  } | null;

  const email = (body?.userName || body?.emails?.[0]?.value || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ detail: "Valid SCIM userName or email required", status: "400" }, { status: 400 });
  }

  const displayName = (body?.displayName || email.split("@")[0] || "Enterprise User").trim().slice(0, 80);
  const role = body?.role === "admin" || body?.role === "viewer" ? body.role : "editor";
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
    details: { email, role },
  });

  return NextResponse.json(
    {
      schemas: ["urn:ietf:params:scim:schemas:core:2.0:User"],
      id: targetUser.id,
      userName: targetUser.email,
      displayName: targetUser.name,
      active: !targetUser.banned,
      emails: [{ value: targetUser.email, primary: true }],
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
  } else if (body?.role === "admin" || body?.role === "editor" || body?.role === "viewer") {
    await db
      .update(workspaceMembers)
      .set({ role: body.role })
      .where(and(eq(workspaceMembers.workspaceId, scim.workspaceId), eq(workspaceMembers.userId, userId)));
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
