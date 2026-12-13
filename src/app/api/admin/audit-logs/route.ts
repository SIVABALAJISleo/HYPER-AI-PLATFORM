import { desc, inArray } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/db";
import { auditLogs, user } from "@/db/schema";
import { authFailed, resolveVcaasContext } from "@/app/api/vcaas/_shared";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await resolveVcaasContext(req, { requireAdmin: true, rateScope: "vcaas-read" });
  if (authFailed(auth)) return auth.response;

  const limitParam = Number(req.nextUrl.searchParams.get("limit") || "100");
  const limit = Number.isFinite(limitParam) ? Math.min(Math.max(Math.trunc(limitParam), 1), 250) : 100;

  const db = getDb();
  const logs = await db
    .select()
    .from(auditLogs)
    .orderBy(desc(auditLogs.createdAt))
    .limit(limit);

  const userIds = Array.from(
    new Set(
      logs.flatMap((log) => [log.actorUserId, log.targetUserId].filter((id): id is string => Boolean(id)))
    )
  );

  const emailMap = new Map<string, string>();
  if (userIds.length > 0) {
    const users = await db
      .select({ id: user.id, email: user.email })
      .from(user)
      .where(inArray(user.id, userIds));
    for (const u of users) {
      emailMap.set(u.id, u.email);
    }
  }

  return NextResponse.json({
    ok: true,
    data: {
      logs: logs.map((log) => ({
        id: log.id,
        actorUserId: log.actorUserId,
        actorEmail: log.actorUserId ? emailMap.get(log.actorUserId) ?? null : null,
        targetUserId: log.targetUserId,
        targetEmail: log.targetUserId ? emailMap.get(log.targetUserId) ?? null : null,
        action: log.action,
        resourceType: log.resourceType,
        resourceId: log.resourceId,
        ipAddress: log.ipAddress,
        details: log.details,
        createdAt: log.createdAt,
      })),
    },
  });
}
