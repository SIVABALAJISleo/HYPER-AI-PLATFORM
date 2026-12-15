import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { authFailed, resolveVcaasContext } from "@/app/api/vcaas/_shared";
import { getDb } from "@/db";
import { workspaceMembers, workspaces } from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import { canAdminWorkspaceRole, listUserWorkspaces } from "@/lib/workspaces";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await resolveVcaasContext(req, { rateScope: "vcaas-read" });
  if (authFailed(auth)) return auth.response;

  const userWorkspaces = await listUserWorkspaces(auth.team.userId);
  const requestedId = req.nextUrl.searchParams.get("workspaceId")?.trim();
  const activeWs =
    userWorkspaces.find((w) => w.id === requestedId) ||
    userWorkspaces.find((w) => w.id === auth.team.activeWorkspaceId) ||
    userWorkspaces[0];

  if (!activeWs) {
    return NextResponse.json({ ok: false, error: "No workspace found." }, { status: 404 });
  }

  const [ws] = await getDb()
    .select({
      id: workspaces.id,
      name: workspaces.name,
      ssoEnabled: workspaces.ssoEnabled,
      ssoDomain: workspaces.ssoDomain,
      ssoEntityId: workspaces.ssoEntityId,
      ssoSsoUrl: workspaces.ssoSsoUrl,
      ssoCertificatePem: workspaces.ssoCertificatePem,
      scimEnabled: workspaces.scimEnabled,
      scimTokenHash: workspaces.scimTokenHash,
      internalPublishOnly: workspaces.internalPublishOnly,
      securityScanSchedule: workspaces.securityScanSchedule,
    })
    .from(workspaces)
    .where(eq(workspaces.id, activeWs.id))
    .limit(1);

  if (!ws) {
    return NextResponse.json({ ok: false, error: "Workspace not found." }, { status: 404 });
  }

  return NextResponse.json({
    ok: true,
    data: {
      workspaceId: ws.id,
      workspaceName: ws.name,
      role: activeWs.role,
      ssoEnabled: ws.ssoEnabled,
      ssoDomain: ws.ssoDomain ?? "",
      ssoEntityId: ws.ssoEntityId ?? "",
      ssoSsoUrl: ws.ssoSsoUrl ?? "",
      hasCertificate: Boolean(ws.ssoCertificatePem),
      scimEnabled: ws.scimEnabled,
      hasScimToken: Boolean(ws.scimTokenHash),
      internalPublishOnly: ws.internalPublishOnly,
      securityScanSchedule: ws.securityScanSchedule,
    },
  });
}

export async function POST(req: NextRequest) {
  const auth = await resolveVcaasContext(req, { rateScope: "vcaas-write" });
  if (authFailed(auth)) return auth.response;

  const body = (await req.json().catch(() => null)) as {
    workspaceId?: string;
    ssoEnabled?: boolean;
    ssoDomain?: string;
    ssoEntityId?: string;
    ssoSsoUrl?: string;
    ssoCertificatePem?: string;
    scimEnabled?: boolean;
    rotateScimToken?: boolean;
    internalPublishOnly?: boolean;
  } | null;

  const workspaceId = body?.workspaceId?.trim() || auth.team.activeWorkspaceId || "";
  if (!workspaceId) {
    return NextResponse.json({ ok: false, error: "workspaceId is required." }, { status: 400 });
  }

  const db = getDb();
  const [member] = await db
    .select({ role: workspaceMembers.role })
    .from(workspaceMembers)
    .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, auth.team.userId)))
    .limit(1);

  if (!member || !canAdminWorkspaceRole(member.role)) {
    return NextResponse.json({ ok: false, error: "Workspace Owner or Admin role required." }, { status: 403 });
  }

  const updates: Partial<typeof workspaces.$inferInsert> = {
    updatedAt: new Date(),
  };

  if (typeof body?.ssoEnabled === "boolean") updates.ssoEnabled = body.ssoEnabled;
  if (typeof body?.ssoDomain === "string") updates.ssoDomain = body.ssoDomain.trim().toLowerCase().slice(0, 120) || null;
  if (typeof body?.ssoEntityId === "string") updates.ssoEntityId = body.ssoEntityId.trim().slice(0, 300) || null;
  if (typeof body?.ssoSsoUrl === "string") {
    const trimmedUrl = body.ssoSsoUrl.trim().slice(0, 500);
    if (trimmedUrl) {
      try {
        const parsed = new URL(trimmedUrl);
        if (parsed.protocol !== "https:") {
          return NextResponse.json({ ok: false, error: "SAML SSO URL must use https://." }, { status: 400 });
        }
      } catch {
        return NextResponse.json({ ok: false, error: "Invalid SAML SSO URL." }, { status: 400 });
      }
    }
    updates.ssoSsoUrl = trimmedUrl || null;
  }
  if (typeof body?.ssoCertificatePem === "string" && body.ssoCertificatePem.trim()) {
    updates.ssoCertificatePem = body.ssoCertificatePem.trim().slice(0, 8000);
  }
  if (typeof body?.scimEnabled === "boolean") updates.scimEnabled = body.scimEnabled;
  if (typeof body?.internalPublishOnly === "boolean") updates.internalPublishOnly = body.internalPublishOnly;

  let generatedScimToken: string | null = null;
  if (body?.rotateScimToken) {
    generatedScimToken = `hyper_scim_${crypto.randomBytes(24).toString("hex")}`;
    updates.scimTokenHash = crypto.createHash("sha256").update(generatedScimToken).digest("hex");
    updates.scimEnabled = true;
  }

  const [updated] = await db
    .update(workspaces)
    .set(updates)
    .where(eq(workspaces.id, workspaceId))
    .returning();

  await recordAuditLog({
    actorUserId: auth.team.userId,
    targetUserId: auth.team.userId,
    action: "enterprise.sso_scim_update",
    resourceType: "workspace",
    resourceId: workspaceId,
    ipAddress: auth.team.ipAddress,
    details: {
      ssoEnabled: updated?.ssoEnabled,
      scimEnabled: updated?.scimEnabled,
      rotatedScimToken: Boolean(generatedScimToken),
      internalPublishOnly: updated?.internalPublishOnly,
    },
  });

  return NextResponse.json({
    ok: true,
    data: {
      workspaceId,
      ssoEnabled: updated?.ssoEnabled ?? false,
      scimEnabled: updated?.scimEnabled ?? false,
      internalPublishOnly: updated?.internalPublishOnly ?? false,
      generatedScimToken,
    },
  });
}
