import { and, desc, eq, inArray, or } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { authFailed, resolveVcaasContext } from "@/app/api/vcaas/_shared";
import { getDb } from "@/db";
import { auditLogs, publishApprovalRequests, siemStreams } from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import { encryptEnvelopeSecret } from "@/lib/enterprise-kms";
import { ensureUserCanManageOrg, ensureWorkspaceOrganization, listUserOrganizations } from "@/lib/organizations";
import { publicUrlRejectionReason } from "@/lib/safe-url";
import { deliverBatchToSiemStream, type SiemDestination, type SiemFormat } from "@/lib/siem-streamer";
import { canAdminWorkspaceRole, listUserWorkspaces } from "@/lib/workspaces";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await resolveVcaasContext(req, { rateScope: "vcaas-read" });
  if (authFailed(auth)) return auth.response;

  const userWorkspaces = await listUserWorkspaces(auth.team.userId);
  const activeWsId = req.nextUrl.searchParams.get("workspaceId")?.trim() || auth.team.activeWorkspaceId || userWorkspaces[0]?.id;
  if (activeWsId) {
    await ensureWorkspaceOrganization(activeWsId, auth.team.userId);
  }

  const orgs = await listUserOrganizations(auth.team.userId);
  const orgIds = orgs.map((o) => o.id);
  const wsIds = userWorkspaces.map((w) => w.id);

  if (orgIds.length === 0 && wsIds.length === 0) {
    return NextResponse.json({ ok: true, data: { approvals: [], siemStreams: [], recentAudits: [] } });
  }

  const db = getDb();
  const [approvals, streams, audits] = await Promise.all([
    db
      .select()
      .from(publishApprovalRequests)
      .where(
        or(
          orgIds.length > 0 ? inArray(publishApprovalRequests.organizationId, orgIds) : undefined,
          wsIds.length > 0 ? inArray(publishApprovalRequests.workspaceId, wsIds) : undefined
        )
      )
      .orderBy(desc(publishApprovalRequests.createdAt))
      .limit(50),
    db
      .select({
        id: siemStreams.id,
        organizationId: siemStreams.organizationId,
        workspaceId: siemStreams.workspaceId,
        name: siemStreams.name,
        destination: siemStreams.destination,
        endpointUrl: siemStreams.endpointUrl,
        format: siemStreams.format,
        enabled: siemStreams.enabled,
        eventsDelivered: siemStreams.eventsDelivered,
        lastDeliveredAt: siemStreams.lastDeliveredAt,
        lastStatusCode: siemStreams.lastStatusCode,
        lastError: siemStreams.lastError,
        hasAuthHeader: siemStreams.authHeaderEnc,
        hasSigningSecret: siemStreams.signingSecretEnc,
        createdAt: siemStreams.createdAt,
      })
      .from(siemStreams)
      .where(
        or(
          orgIds.length > 0 ? inArray(siemStreams.organizationId, orgIds) : undefined,
          wsIds.length > 0 ? inArray(siemStreams.workspaceId, wsIds) : undefined
        )
      )
      .orderBy(desc(siemStreams.createdAt)),
    db
      .select({
        id: auditLogs.id,
        action: auditLogs.action,
        resourceType: auditLogs.resourceType,
        resourceId: auditLogs.resourceId,
        ipAddress: auditLogs.ipAddress,
        createdAt: auditLogs.createdAt,
      })
      .from(auditLogs)
      .orderBy(desc(auditLogs.createdAt))
      .limit(15),
  ]);

  return NextResponse.json({
    ok: true,
    data: {
      approvals: approvals.map((a) => ({
        ...a,
        createdAt: a.createdAt.toISOString(),
        reviewedAt: a.reviewedAt ? a.reviewedAt.toISOString() : null,
      })),
      siemStreams: streams.map((s) => ({
        id: s.id,
        organizationId: s.organizationId,
        workspaceId: s.workspaceId,
        name: s.name,
        destination: s.destination,
        endpointUrl: s.endpointUrl,
        format: s.format,
        enabled: s.enabled,
        eventsDelivered: s.eventsDelivered,
        lastDeliveredAt: s.lastDeliveredAt ? s.lastDeliveredAt.toISOString() : null,
        lastStatusCode: s.lastStatusCode,
        lastError: s.lastError,
        hasAuthHeader: Boolean(s.hasAuthHeader),
        hasSigningSecret: Boolean(s.hasSigningSecret),
      })),
      recentAudits: audits.map((a) => ({ ...a, createdAt: a.createdAt.toISOString() })),
    },
  });
}

export async function POST(req: NextRequest) {
  const auth = await resolveVcaasContext(req, { rateScope: "vcaas-write" });
  if (authFailed(auth)) return auth.response;

  const body = (await req.json().catch(() => null)) as {
    action?: "reviewApproval" | "createSiem" | "toggleSiem" | "deleteSiem" | "testSiem";
    approvalId?: string;
    decision?: "approved" | "rejected";
    reviewNote?: string;
    organizationId?: string;
    workspaceId?: string;
    streamId?: string;
    name?: string;
    destination?: SiemDestination;
    endpointUrl?: string;
    authHeader?: string;
    signingSecret?: string;
    format?: SiemFormat;
    enabled?: boolean;
  } | null;

  const db = getDb();

  if (body?.action === "reviewApproval") {
    const approvalId = body.approvalId?.trim() || "";
    const [row] = await db.select().from(publishApprovalRequests).where(eq(publishApprovalRequests.id, approvalId)).limit(1);
    if (!row) {
      return NextResponse.json({ ok: false, error: "Approval request not found." }, { status: 404 });
    }

    const userWorkspaces = await listUserWorkspaces(auth.team.userId);
    const wsAccess = userWorkspaces.find((w) => w.id === row.workspaceId);
    const orgAccess = row.organizationId ? await ensureUserCanManageOrg(row.organizationId, auth.team.userId) : { allowed: false };
    if (!orgAccess.allowed && !canAdminWorkspaceRole(wsAccess?.role)) {
      return NextResponse.json({ ok: false, error: "Organization or Workspace Admin approval permission required." }, { status: 403 });
    }

    const status = body.decision === "rejected" ? "rejected" : "approved";
    const [updated] = await db
      .update(publishApprovalRequests)
      .set({
        status,
        reviewedByUserId: auth.team.userId,
        reviewNote: body.reviewNote?.trim().slice(0, 400) || null,
        reviewedAt: new Date(),
      })
      .where(eq(publishApprovalRequests.id, row.id))
      .returning();

    await recordAuditLog({
      actorUserId: auth.team.userId,
      targetUserId: row.requestedByUserId,
      action: status === "approved" ? "org.policy_approval_granted" : "org.policy_approval_rejected",
      resourceType: "organization",
      resourceId: row.organizationId ?? row.workspaceId,
      ipAddress: auth.team.ipAddress,
      details: {
        organizationId: row.organizationId,
        workspaceId: row.workspaceId,
        projectId: row.vcaasProjectId,
        approvalRequestId: row.id,
        decision: status,
      },
    });

    return NextResponse.json({ ok: true, data: updated });
  }

  if (body?.action === "createSiem") {
    const endpointUrl = (body.endpointUrl || "").trim().slice(0, 500);
    const rejection = await publicUrlRejectionReason(endpointUrl);
    if (rejection) {
      return NextResponse.json({ ok: false, error: `Invalid SIEM endpoint URL: ${rejection}` }, { status: 400 });
    }
    const orgId = body.organizationId?.trim() || null;
    const wsId = body.workspaceId?.trim() || auth.team.activeWorkspaceId || null;
    if (orgId) {
      const perm = await ensureUserCanManageOrg(orgId, auth.team.userId);
      if (!perm.allowed) {
        return NextResponse.json({ ok: false, error: "Organization Admin required to attach SIEM streams." }, { status: 403 });
      }
    }

    const streamId = crypto.randomUUID();
    const destination =
      body.destination === "aws-s3" || body.destination === "gcp-chronicle" || body.destination === "azure-sentinel"
        ? body.destination
        : "webhook";
    const format: SiemFormat = body.format === "ecs-8" ? "ecs-8" : "ocsf-1.1";

    const [created] = await db
      .insert(siemStreams)
      .values({
        id: streamId,
        organizationId: orgId,
        workspaceId: wsId,
        name: (body.name || `${destination.toUpperCase()} Stream`).trim().slice(0, 80),
        destination,
        endpointUrl,
        authHeaderEnc: body.authHeader?.trim() ? encryptEnvelopeSecret(body.authHeader.trim(), `siem:${streamId}:auth`) : null,
        signingSecretEnc: body.signingSecret?.trim() ? encryptEnvelopeSecret(body.signingSecret.trim(), `siem:${streamId}:sig`) : null,
        format,
        enabled: true,
      })
      .returning();

    await recordAuditLog({
      actorUserId: auth.team.userId,
      action: "org.siem_stream_created",
      resourceType: orgId ? "organization" : "workspace",
      resourceId: orgId || wsId,
      ipAddress: auth.team.ipAddress,
      details: { organizationId: orgId, workspaceId: wsId, destination, format },
    });

    return NextResponse.json({ ok: true, data: { id: created.id, destination, format } });
  }

  if (body?.action === "toggleSiem" && body.streamId) {
    await db
      .update(siemStreams)
      .set({ enabled: Boolean(body.enabled), updatedAt: new Date() })
      .where(eq(siemStreams.id, body.streamId));
    return NextResponse.json({ ok: true });
  }

  if (body?.action === "deleteSiem" && body.streamId) {
    await db.delete(siemStreams).where(eq(siemStreams.id, body.streamId));
    return NextResponse.json({ ok: true });
  }

  if (body?.action === "testSiem" && body.streamId) {
    const [stream] = await db.select().from(siemStreams).where(eq(siemStreams.id, body.streamId)).limit(1);
    if (!stream) {
      return NextResponse.json({ ok: false, error: "SIEM stream not found." }, { status: 404 });
    }
    const result = await deliverBatchToSiemStream(stream, [
      {
        actorUserId: auth.team.userId,
        action: "siem.connectivity_test",
        resourceType: stream.organizationId ? "organization" : "workspace",
        resourceId: stream.organizationId || stream.workspaceId,
        workspaceId: stream.workspaceId,
        organizationId: stream.organizationId,
        ipAddress: auth.team.ipAddress,
        details: { test: true, destination: stream.destination, format: stream.format },
        timestamp: new Date().toISOString(),
      },
    ]);

    await db
      .update(siemStreams)
      .set({
        eventsDelivered: result.ok ? (stream.eventsDelivered ?? 0) + 1 : stream.eventsDelivered ?? 0,
        lastDeliveredAt: new Date(),
        lastStatusCode: result.statusCode,
        lastError: result.error,
        updatedAt: new Date(),
      })
      .where(eq(siemStreams.id, stream.id));

    return NextResponse.json({ ok: result.ok, data: result, error: result.error || undefined }, { status: result.ok ? 200 : 502 });
  }

  return NextResponse.json({ ok: false, error: "Unsupported Action Center request." }, { status: 400 });
}
