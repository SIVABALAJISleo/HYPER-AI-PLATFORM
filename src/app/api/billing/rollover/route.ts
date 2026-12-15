import crypto from "node:crypto";
import { gt, ne, and } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { authFailed, resolveVcaasContext } from "@/app/api/vcaas/_shared";
import { getDb, isDatabaseConfigured } from "@/db";
import { ensureEnterpriseSchema } from "@/db/ensure-enterprise";
import { userQuotas } from "@/db/schema";
import { applyMonthlyCreditRolloverIfDue } from "@/lib/credits";

export const dynamic = "force-dynamic";

function isAuthorizedCron(req: NextRequest): boolean {
  const cronSecret = (process.env.CRON_SECRET || "").trim();
  if (!cronSecret) return false;
  const authHeader = (req.headers.get("authorization") || "").trim();
  const match = /^Bearer\s+(.+)$/i.exec(authHeader);
  const supplied = match?.[1]?.trim() || "";
  if (!supplied) return false;
  const a = Buffer.from(cronSecret, "utf8");
  const b = Buffer.from(supplied, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function POST(req: NextRequest) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ ok: false, error: "Database not configured" }, { status: 503 });
  }

  if (!isAuthorizedCron(req)) {
    const auth = await resolveVcaasContext(req, { requireAdmin: true, rateScope: "admin-write" });
    if (authFailed(auth)) return auth.response;
  } else {
    await ensureEnterpriseSchema();
  }

  const paidRows = await getDb()
    .select({ userId: userQuotas.userId })
    .from(userQuotas)
    .where(and(ne(userQuotas.plan, "free"), gt(userQuotas.monthlyCreditsGrant, "0")));

  let rolledCount = 0;
  for (const row of paidRows) {
    const res = await applyMonthlyCreditRolloverIfDue(row.userId).catch(() => null);
    if (res?.rolledOver) rolledCount += 1;
  }

  return NextResponse.json({
    ok: true,
    data: { checkedAccounts: paidRows.length, rolledOverAccounts: rolledCount },
  });
}
