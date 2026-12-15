import crypto from "node:crypto";
import { and, eq, or } from "drizzle-orm";
import { waitUntil } from "@vercel/functions";
import { getDb, isDatabaseConfigured } from "@/db";
import { ensureEnterpriseSchema } from "@/db/ensure-enterprise";
import { siemStreams } from "@/db/schema";
import { decryptEnvelopeSecret } from "@/lib/enterprise-kms";
import { publicUrlRejectionReason } from "@/lib/safe-url";

export type SiemDestination = "aws-s3" | "gcp-chronicle" | "azure-sentinel" | "webhook";
export type SiemFormat = "ocsf-1.1" | "ecs-8";

export interface SiemAuditEventInput {
  actorUserId?: string | null;
  targetUserId?: string | null;
  action: string;
  resourceType?: string | null;
  resourceId?: string | null;
  ipAddress?: string | null;
  details?: Record<string, unknown> | null;
  workspaceId?: string | null;
  organizationId?: string | null;
  timestamp?: string;
}

/** Formats an internal audit log entry as OCSF 1.1 or ECS 8 JSON for enterprise SIEM ingestion. */
export function formatSiemEvent(event: SiemAuditEventInput, format: SiemFormat): Record<string, unknown> {
  const ts = event.timestamp || new Date().toISOString();
  if (format === "ecs-8") {
    return {
      "@timestamp": ts,
      ecs: { version: "8.11.0" },
      event: {
        kind: "event",
        action: event.action,
        category: ["iam", "configuration"],
        outcome: event.action.includes("blocked") || event.action.includes("rejected") ? "failure" : "success",
      },
      user: {
        id: event.actorUserId ?? null,
        target: { id: event.targetUserId ?? null },
      },
      source: { ip: event.ipAddress ?? null },
      hyper: {
        resourceType: event.resourceType ?? null,
        resourceId: event.resourceId ?? null,
        workspaceId: event.workspaceId ?? null,
        organizationId: event.organizationId ?? null,
        details: event.details ?? {},
      },
    };
  }

  return {
    class_uid: 6003,
    class_name: "API Activity",
    category_uid: 6,
    category_name: "Application Activity",
    time: Date.parse(ts) || Date.now(),
    timestamp_iso: ts,
    metadata: { version: "1.1.0", product: { name: "HYPER AI PLATFORM", vendor_name: "HYPER TECHNOLOGIES" } },
    activity_name: event.action,
    actor: { user: { uid: event.actorUserId ?? null } },
    src_endpoint: { ip: event.ipAddress ?? null },
    resource: {
      type: event.resourceType ?? null,
      uid: event.resourceId ?? null,
      workspace_id: event.workspaceId ?? null,
      organization_id: event.organizationId ?? null,
    },
    unmapped: event.details ?? {},
  };
}

/** Sends a signed batch of SIEM events to a configured endpoint after SSRF validation. */
export async function deliverBatchToSiemStream(
  stream: {
    id: string;
    destination: string;
    endpointUrl: string;
    authHeaderEnc: string | null;
    signingSecretEnc: string | null;
    format: string;
  },
  events: SiemAuditEventInput[]
): Promise<{ ok: boolean; statusCode: number | null; error: string | null }> {
  if (events.length === 0) return { ok: true, statusCode: 204, error: null };

  const rejection = await publicUrlRejectionReason(stream.endpointUrl);
  if (rejection) {
    return { ok: false, statusCode: null, error: `SSRF guard blocked SIEM endpoint: ${rejection}` };
  }

  const fmt: SiemFormat = stream.format === "ecs-8" ? "ecs-8" : "ocsf-1.1";
  const payloadObj = {
    source: "hyper-ai-platform",
    destination: stream.destination,
    format: fmt,
    count: events.length,
    events: events.map((e) => formatSiemEvent(e, fmt)),
  };
  const body = JSON.stringify(payloadObj);

  const authHeader = decryptEnvelopeSecret(stream.authHeaderEnc, `siem:${stream.id}:auth`);
  const signingSecret = decryptEnvelopeSecret(stream.signingSecretEnc, `siem:${stream.id}:sig`);

  const headers: Record<string, string> = {
    "content-type": "application/json",
    "x-hyper-siem-destination": stream.destination,
    "x-hyper-siem-format": fmt,
  };
  if (authHeader) {
    headers["authorization"] = authHeader;
  }
  if (signingSecret) {
    headers["x-hyper-siem-signature"] = `sha256=${crypto.createHmac("sha256", signingSecret).update(body).digest("hex")}`;
  }

  try {
    const res = await fetch(stream.endpointUrl, {
      method: "POST",
      headers,
      body,
      redirect: "error",
      signal: AbortSignal.timeout(8_000),
    });
    const ok = res.ok;
    return { ok, statusCode: res.status, error: ok ? null : `HTTP ${res.status}` };
  } catch (err) {
    return {
      ok: false,
      statusCode: null,
      error: err instanceof Error ? err.message.slice(0, 240) : "SIEM delivery failed",
    };
  }
}

/** Dispatches an audit log entry asynchronously to all enabled SIEM streams matching org/workspace or global scope. */
export function scheduleSiemStreamDispatch(event: SiemAuditEventInput): void {
  if (!isDatabaseConfigured()) return;
  if (event.action.startsWith("siem.")) return;

  const task = (async () => {
    try {
      await ensureEnterpriseSchema();
      const db = getDb();
      const streams = await db
        .select()
        .from(siemStreams)
        .where(
          and(
            eq(siemStreams.enabled, true),
            event.organizationId && event.workspaceId
              ? or(eq(siemStreams.organizationId, event.organizationId), eq(siemStreams.workspaceId, event.workspaceId))
              : undefined
          )
        );
      if (streams.length === 0) return;

      for (const s of streams) {
        if (s.organizationId && event.organizationId && s.organizationId !== event.organizationId) continue;
        if (s.workspaceId && event.workspaceId && s.workspaceId !== event.workspaceId) continue;

        const res = await deliverBatchToSiemStream(s, [event]);
        await db
          .update(siemStreams)
          .set({
            eventsDelivered: res.ok ? (s.eventsDelivered ?? 0) + 1 : s.eventsDelivered ?? 0,
            lastDeliveredAt: new Date(),
            lastStatusCode: res.statusCode,
            lastError: res.error,
            updatedAt: new Date(),
          })
          .where(eq(siemStreams.id, s.id))
          .catch(() => {});
      }
    } catch {
      // Never break core requests if SIEM sink is unreachable
    }
  })();

  try {
    waitUntil(task);
  } catch {
    void task;
  }
}
