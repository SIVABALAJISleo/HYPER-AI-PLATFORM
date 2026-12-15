import { eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/db";
import { user } from "@/db/schema";
import { getUserQuota } from "@/lib/credits";
import { authFailed, resolveVcaasContext } from "@/app/api/vcaas/_shared";
import { listUserWorkspaces } from "@/lib/workspaces";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await resolveVcaasContext(req, { rateScope: "vcaas-read" });
  if (authFailed(auth)) return auth.response;

  const db = getDb();
  const [account] = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      emailVerified: user.emailVerified,
    })
    .from(user)
    .where(eq(user.id, auth.team.userId))
    .limit(1);

  if (!account) {
    return NextResponse.json(
      { ok: false, error: "Account not found.", code: "UNAUTHORIZED" },
      { status: 401 }
    );
  }

  const [quota, workspaceList] = await Promise.all([
    getUserQuota(auth.team.userId),
    listUserWorkspaces(auth.team.userId).catch(() => []),
  ]);

  return NextResponse.json({
    ok: true,
    data: {
      id: account.id,
      name: account.name,
      email: account.email,
      role: account.role || "user",
      emailVerified: account.emailVerified,
      creditsBalance: quota.creditsBalance,
      rolloverCreditsBalance: quota.rolloverCreditsBalance,
      monthlyCreditsGrant: quota.monthlyCreditsGrant,
      plan: quota.plan,
      freeCreditsGranted: quota.freeCreditsGranted,
      activeWorkspaceId: auth.team.activeWorkspaceId ?? workspaceList[0]?.id ?? null,
      workspaces: workspaceList,
    },
  });
}
