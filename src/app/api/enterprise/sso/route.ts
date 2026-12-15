import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { authFailed, resolveVcaasContext } from "@/app/api/vcaas/_shared";
import { getDb } from "@/db";
import { scimGroupRoleMappings, workspaceMembers, workspaces } from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import { encryptEnvelopeSecret } from "@/lib/enterprise-kms";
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

  const db = getDb();
  const [[ws], groupMappings] = await Promise.all([
    db.select().from(workspaces).where(eq(workspaces.id, activeWs.id)).limit(1),
    db.select().from(scimGroupRoleMappings).where(eq(scimGroupRoleMappings.workspaceId, activeWs.id)),
  ]);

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
      ssoProtocol: ws.ssoProtocol === "oidc" ? "oidc" : "saml",
      ssoDomain: ws.ssoDomain ?? "",
      ssoEntityId: ws.ssoEntityId ?? "",
      ssoSsoUrl: ws.ssoSsoUrl ?? "",
      hasCertificate: Boolean(ws.ssoCertificatePem),
      oidcClientId: ws.oidcClientId ?? "",
      hasOidcSecret: Boolean(ws.oidcClientSecretEnc),
      oidcIssuerUrl: ws.oidcIssuerUrl ?? "",
      oidcAuthUrl: ws.oidcAuthUrl ?? "",
      oidcTokenUrl: ws.oidcTokenUrl ?? "",
      oidcUserInfoUrl: ws.oidcUserInfoUrl ?? "",
      oidcScopes: ws.oidcScopes ?? "openid profile email groups",
      scimEnabled: ws.scimEnabled,
      hasScimToken: Boolean(ws.scimTokenHash),
      internalPublishOnly: ws.internalPublishOnly,
      securityScanSchedule: ws.securityScanSchedule,
      scimGroupMappings: groupMappings.map((g) => ({
        id: g.id,
        externalGroupId: g.externalGroupId,
        displayName: g.displayName,
        mappedRole: g.mappedRole,
        memberCount: (g.memberUserIdsJson || []).length,
      })),
    },
  });
}

function validateHttpsUrl(raw: string | undefined, label: string): { ok: true; value: string | null } | { ok: false; error: string } {
  const trimmed = (raw || "").trim().slice(0, 500);
  if (!trimmed) return { ok: true, value: null };
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") {
      return { ok: false, error: `${label} must use https://.` };
    }
    return { ok: true, value: trimmed };
  } catch {
    return { ok: false, error: `Invalid ${label}.` };
  }
}

export async function POST(req: NextRequest) {
  const auth = await resolveVcaasContext(req, { rateScope: "vcaas-write" });
  if (authFailed(auth)) return auth.response;

  const body = (await req.json().catch(() => null)) as {
    action?: "save" | "upsertGroupMapping" | "deleteGroupMapping";
    workspaceId?: string;
    ssoEnabled?: boolean;
    ssoProtocol?: "saml" | "oidc";
    ssoDomain?: string;
    ssoEntityId?: string;
    ssoSsoUrl?: string;
    ssoCertificatePem?: string;
    oidcClientId?: string;
    oidcClientSecret?: string;
    oidcIssuerUrl?: string;
    oidcAuthUrl?: string;
    oidcTokenUrl?: string;
    oidcUserInfoUrl?: string;
    oidcScopes?: string;
    scimEnabled?: boolean;
    rotateScimToken?: boolean;
    internalPublishOnly?: boolean;
    mappingId?: string;
    externalGroupId?: string;
    displayName?: string;
    mappedRole?: "admin" | "editor" | "viewer";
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

  if (body?.action === "upsertGroupMapping") {
    const displayName = (body.displayName || "").trim().slice(0, 120);
    const externalGroupId = (body.externalGroupId || displayName).trim().slice(0, 160);
    if (!displayName || !externalGroupId) {
      return NextResponse.json({ ok: false, error: "Group display name is required." }, { status: 400 });
    }
    const mappedRole = body.mappedRole === "admin" || body.mappedRole === "viewer" ? body.mappedRole : "editor";
    await db
      .insert(scimGroupRoleMappings)
      .values({ workspaceId, externalGroupId, displayName, mappedRole })
      .onConflictDoUpdate({
        target: [scimGroupRoleMappings.workspaceId, scimGroupRoleMappings.externalGroupId],
        set: { displayName, mappedRole, updatedAt: new Date() },
      });
    return NextResponse.json({ ok: true });
  }

  if (body?.action === "deleteGroupMapping" && body.mappingId) {
    await db
      .delete(scimGroupRoleMappings)
      .where(and(eq(scimGroupRoleMappings.id, body.mappingId), eq(scimGroupRoleMappings.workspaceId, workspaceId)));
    return NextResponse.json({ ok: true });
  }

  const updates: Partial<typeof workspaces.$inferInsert> = {
    updatedAt: new Date(),
  };

  if (typeof body?.ssoEnabled === "boolean") updates.ssoEnabled = body.ssoEnabled;
  if (body?.ssoProtocol === "saml" || body?.ssoProtocol === "oidc") updates.ssoProtocol = body.ssoProtocol;
  if (typeof body?.ssoDomain === "string") updates.ssoDomain = body.ssoDomain.trim().toLowerCase().slice(0, 120) || null;
  if (typeof body?.ssoEntityId === "string") updates.ssoEntityId = body.ssoEntityId.trim().slice(0, 300) || null;

  if (typeof body?.ssoSsoUrl === "string") {
    const check = validateHttpsUrl(body.ssoSsoUrl, "SAML SSO URL");
    if (check.ok === false) return NextResponse.json({ ok: false, error: check.error }, { status: 400 });
    updates.ssoSsoUrl = check.value;
  }
  if (typeof body?.ssoCertificatePem === "string" && body.ssoCertificatePem.trim()) {
    updates.ssoCertificatePem = body.ssoCertificatePem.trim().slice(0, 8000);
  }

  if (typeof body?.oidcClientId === "string") updates.oidcClientId = body.oidcClientId.trim().slice(0, 200) || null;
  if (typeof body?.oidcClientSecret === "string" && body.oidcClientSecret.trim()) {
    updates.oidcClientSecretEnc = encryptEnvelopeSecret(body.oidcClientSecret.trim(), `ws:${workspaceId}:oidc`);
  }
  for (const [field, label] of [
    ["oidcIssuerUrl", "OIDC Issuer URL"],
    ["oidcAuthUrl", "OIDC Authorization URL"],
    ["oidcTokenUrl", "OIDC Token URL"],
    ["oidcUserInfoUrl", "OIDC UserInfo URL"],
  ] as const) {
    const rawVal = body?.[field];
    if (typeof rawVal === "string") {
      const check = validateHttpsUrl(rawVal, label);
      if (check.ok === false) return NextResponse.json({ ok: false, error: check.error }, { status: 400 });
      updates[field] = check.value;
    }
  }
  if (typeof body?.oidcScopes === "string" && body.oidcScopes.trim()) {
    updates.oidcScopes = body.oidcScopes.trim().slice(0, 200);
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
      workspaceId,
      ssoEnabled: updated?.ssoEnabled,
      ssoProtocol: updated?.ssoProtocol,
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
      ssoProtocol: updated?.ssoProtocol ?? "saml",
      scimEnabled: updated?.scimEnabled ?? false,
      hasScimToken: Boolean(updated?.scimTokenHash),
      generatedScimToken,
      internalPublishOnly: updated?.internalPublishOnly ?? false,
    },
  });
}
