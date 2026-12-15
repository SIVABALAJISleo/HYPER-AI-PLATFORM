import { getDb, isDatabaseConfigured, type AppDb } from "@/db";
import { auditLogs } from "@/db/schema";
import { scheduleSiemStreamDispatch } from "@/lib/siem-streamer";

export interface AuditLogInput {
  actorUserId?: string | null;
  targetUserId?: string | null;
  action: string;
  resourceType?: string | null;
  resourceId?: string | null;
  ipAddress?: string | null;
  details?: Record<string, unknown> | null;
}

export function extractClientIp(reqOrHeaders?: Request | Headers | null): string {
  if (!reqOrHeaders) return "unknown";
  const hdrs = reqOrHeaders instanceof Headers ? reqOrHeaders : reqOrHeaders.headers;
  // Prefer Vercel edge-set headers first so spoofed client X-Forwarded-For values cannot bypass IP limits.
  const vercelIp = hdrs.get("x-vercel-forwarded-for");
  if (vercelIp) {
    const first = vercelIp.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = hdrs.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const xff = hdrs.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  return "unknown";
}

type TxLike = Pick<AppDb, "insert">;

export async function recordAuditLog(input: AuditLogInput, tx?: TxLike): Promise<void> {
  if (!tx && !isDatabaseConfigured()) return;
  try {
    const runner = tx ?? getDb();
    await runner.insert(auditLogs).values({
      actorUserId: input.actorUserId ?? null,
      targetUserId: input.targetUserId ?? null,
      action: input.action,
      resourceType: input.resourceType ?? null,
      resourceId: input.resourceId ?? null,
      ipAddress: input.ipAddress ?? null,
      details: input.details ?? null,
    });
    if (!tx) {
      const detailsObj = input.details && typeof input.details === "object" ? input.details : null;
      scheduleSiemStreamDispatch({
        ...input,
        workspaceId:
          typeof detailsObj?.workspaceId === "string"
            ? detailsObj.workspaceId
            : input.resourceType === "workspace"
            ? input.resourceId
            : null,
        organizationId:
          typeof detailsObj?.organizationId === "string"
            ? detailsObj.organizationId
            : input.resourceType === "organization"
            ? input.resourceId
            : null,
        timestamp: new Date().toISOString(),
      });
    }
  } catch (err) {
    console.error("[audit] Failed to write audit log:", err);
  }
}
