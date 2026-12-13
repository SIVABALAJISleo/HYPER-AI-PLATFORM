import { metric } from "@vercel/functions";
import { NextRequest, NextResponse } from "next/server";
import { isBotBlocked, verifyHumanBotId } from "@/lib/bot-protection";
import { adjustUserCredits } from "@/lib/credits";
import { authFailed, resolveVcaasContext } from "@/app/api/vcaas/_shared";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const botCheck = await verifyHumanBotId();
  if (isBotBlocked(botCheck)) {
    metric("hyper.admin.credit_adjust", 1, { outcome: "bot_blocked" });
    return botCheck.response;
  }

  const auth = await resolveVcaasContext(req, { requireAdmin: true, rateScope: "admin-write" });
  if (authFailed(auth)) {
    metric("hyper.admin.credit_adjust", 1, { outcome: auth.response.status === 429 ? "rate_limited" : "unauthorized" });
    return auth.response;
  }

  const body = (await req.json().catch(() => null)) as {
    userId?: unknown;
    delta?: unknown;
    reason?: unknown;
  } | null;

  const userId = typeof body?.userId === "string" ? body.userId.trim() : "";
  const delta = typeof body?.delta === "number" ? body.delta : Number(body?.delta);
  const reason =
    typeof body?.reason === "string" ? body.reason.trim().slice(0, 300) : "Admin credit adjustment";

  if (!userId) {
    return NextResponse.json(
      { ok: false, error: "userId is required.", code: "VALIDATION_ERROR" },
      { status: 400 }
    );
  }
  if (!Number.isFinite(delta) || delta === 0 || Math.abs(delta) > 100_000) {
    return NextResponse.json(
      { ok: false, error: "delta must be a non-zero number within [-100000, 100000].", code: "VALIDATION_ERROR" },
      { status: 400 }
    );
  }

  const result = await adjustUserCredits({
    adminUserId: auth.team.userId,
    targetUserId: userId,
    delta,
    reason,
    ipAddress: auth.team.ipAddress,
  });

  if (result.ok === false) {
    metric("hyper.admin.credit_adjust", 1, { outcome: "rejected" });
    const status = result.error.toLowerCase().includes("not found") ? 404 : 400;
    return NextResponse.json(
      { ok: false, error: result.error, code: status === 404 ? "NOT_FOUND" : "VALIDATION_ERROR" },
      { status }
    );
  }

  metric("hyper.admin.credit_adjust", 1, { outcome: "ok" });
  return NextResponse.json({
    ok: true,
    data: {
      userId,
      delta: Math.round(delta * 100) / 100,
      balanceAfter: result.balanceAfter,
    },
  });
}
