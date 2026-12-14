import { checkBotId } from "botid/server";
import { NextResponse } from "next/server";

const VERCEL_REQUEST_CONTEXT_SYMBOL = Symbol.for("@vercel/request-context");

export type BotCheckResult = { allowed: true } | { allowed: false; response: NextResponse };
export type BotBlockedResult = Extract<BotCheckResult, { allowed: false }>;

export function isBotBlocked(result: BotCheckResult): result is BotBlockedResult {
  return result.allowed === false;
}

function canRunBotIdVerification(): boolean {
  if (process.env.ENABLE_STRICT_BOTID !== "true") return false;
  if (process.env.NODE_ENV !== "production") return true;
  if (!process.env.VERCEL && !process.env.VERCEL_ENV) return false;
  const g = globalThis as Record<
    symbol,
    { get?: () => { mutateResponseHeadersBeforeFlush?: unknown } } | undefined
  >;
  return Boolean(g[VERCEL_REQUEST_CONTEXT_SYMBOL]?.get?.()?.mutateResponseHeadersBeforeFlush);
}

/**
 * Evaluates Vercel BotID when explicitly strict-enabled (`ENABLE_STRICT_BOTID=true`).
 * Avoids blocking real browser users behind privacy/ad-blocker extensions on authenticated
 * workspace actions (where Better Auth sessions, Redis rate limiting, CORS, and quota locks protect endpoints).
 */
export async function verifyHumanBotId(): Promise<BotCheckResult> {
  if (!canRunBotIdVerification()) {
    return { allowed: true };
  }

  let verdict: Awaited<ReturnType<typeof checkBotId>>;
  try {
    verdict = await checkBotId({
      advancedOptions: { checkLevel: "basic" },
    });
  } catch (err) {
    console.warn(
      "[botid] Verification skipped due to runtime error:",
      err instanceof Error ? err.message : String(err)
    );
    return { allowed: true };
  }

  if (verdict.isBot) {
    return {
      allowed: false,
      response: NextResponse.json(
        {
          ok: false,
          error: "Automated bot traffic blocked by security verification.",
          code: "BOT_DETECTED",
          data: null,
        },
        {
          status: 403,
          headers: { "Cache-Control": "no-store" },
        }
      ),
    };
  }

  return { allowed: true };
}
