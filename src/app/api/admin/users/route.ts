import { desc, eq, sql } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/db";
import { user, userProjects, userQuotas } from "@/db/schema";
import { parseCreditNumeric } from "@/lib/credits";
import { authFailed, resolveVcaasContext } from "@/app/api/vcaas/_shared";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await resolveVcaasContext(req, { requireAdmin: true, rateScope: "vcaas-read" });
  if (authFailed(auth)) return auth.response;

  const db = getDb();
  const rows = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
      role: user.role,
      banned: user.banned,
      createdAt: user.createdAt,
      creditsBalance: userQuotas.creditsBalance,
      freeCreditsGranted: userQuotas.freeCreditsGranted,
    })
    .from(user)
    .leftJoin(userQuotas, eq(user.id, userQuotas.userId))
    .orderBy(desc(user.createdAt))
    .limit(200);

  const projectCounts = await db
    .select({
      userId: userProjects.userId,
      count: sql<number>`count(*)::int`,
    })
    .from(userProjects)
    .groupBy(userProjects.userId);

  const countsMap = new Map(projectCounts.map((r) => [r.userId, Number(r.count) || 0]));

  return NextResponse.json({
    ok: true,
    data: {
      users: rows.map((row) => ({
        id: row.id,
        name: row.name,
        email: row.email,
        emailVerified: row.emailVerified,
        role: row.role || "user",
        banned: Boolean(row.banned),
        createdAt: row.createdAt,
        creditsBalance: parseCreditNumeric(row.creditsBalance),
        freeCreditsGranted: Boolean(row.freeCreditsGranted),
        projectsCount: countsMap.get(row.id) ?? 0,
      })),
    },
  });
}
