import { metric } from "@vercel/functions";
import { NextRequest, NextResponse } from "next/server";
import { toNextJsHandler } from "better-auth/next-js";
import { isDatabaseConfigured } from "@/db";
import { extractClientIp } from "@/lib/audit";
import { getAuth } from "@/lib/auth";
import { isBotBlocked, verifyHumanBotId } from "@/lib/bot-protection";
import { applyRateLimit, rateLimitExceededResponse } from "@/lib/rate-limit";

const BOTID_PROTECTED_AUTH_PATHS = new Set([
  "/api/auth/sign-in/email",
  "/api/auth/sign-up/email",
  "/api/auth/send-verification-email",
]);

function resolveAuthMetricAction(pathname: string): string {
  if (pathname.endsWith("/sign-in/email")) return "sign-in";
  if (pathname.endsWith("/sign-up/email")) return "sign-up";
  if (pathname.endsWith("/send-verification-email")) return "verify";
  return "other";
}

async function dispatchAuth(method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", req: NextRequest) {
  const pathname = req.nextUrl.pathname;
  const action = resolveAuthMetricAction(pathname);
  const startedAt = performance.now();

  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "DATABASE_URL is not configured.", code: "DATABASE_UNCONFIGURED" },
      { status: 503 }
    );
  }

  const rl = await applyRateLimit("auth", extractClientIp(req));
  if (!rl.allowed) {
    metric("hyper.auth.request", 1, { action, outcome: "rate_limited" });
    return rateLimitExceededResponse(rl);
  }

  if (method === "POST" && BOTID_PROTECTED_AUTH_PATHS.has(pathname)) {
    const botCheck = await verifyHumanBotId();
    if (isBotBlocked(botCheck)) {
      metric("hyper.auth.request", 1, { action, outcome: "bot_blocked" });
      return botCheck.response;
    }
  }

  try {
    const handlers = toNextJsHandler(getAuth());
    const response = await handlers[method](req);
    if (method === "POST") {
      metric("hyper.auth.request", 1, {
        action,
        outcome: response.ok ? "ok" : "rejected",
      });
      metric("hyper.auth.duration_ms", performance.now() - startedAt, { action });
    }
    return response;
  } catch (err) {
    if (method === "POST") {
      metric("hyper.auth.request", 1, { action, outcome: "error" });
    }
    throw err;
  }
}

export const GET = (req: NextRequest) => dispatchAuth("GET", req);
export const POST = (req: NextRequest) => dispatchAuth("POST", req);
export const PATCH = (req: NextRequest) => dispatchAuth("PATCH", req);
export const PUT = (req: NextRequest) => dispatchAuth("PUT", req);
export const DELETE = (req: NextRequest) => dispatchAuth("DELETE", req);
