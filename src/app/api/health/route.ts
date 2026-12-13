import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, pingDatabase } from "@/db";
import { extractClientIp } from "@/lib/audit";
import { applyRateLimit, rateLimitExceededResponse } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const GLOBAL_HEALTH_CACHE_KEY = "__creable_health_cache__";
const HEALTH_CACHE_TTL_MS = 5_000;

interface CachedHealth {
  checkedAt: number;
  db: "ok" | "unconfigured" | "error";
  latencyMs: number;
}

/** Lightweight uptime and readiness probe with a short-lived memoized DB check to resist floods. */
export async function GET(req: NextRequest) {
  const rl = await applyRateLimit("health", extractClientIp(req));
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl);
  }

  const now = Date.now();
  const g = globalThis as unknown as Record<string, CachedHealth | undefined>;
  const cached = g[GLOBAL_HEALTH_CACHE_KEY];

  let snapshot: CachedHealth;
  if (cached && now - cached.checkedAt < HEALTH_CACHE_TTL_MS) {
    snapshot = cached;
  } else if (!isDatabaseConfigured()) {
    snapshot = { checkedAt: now, db: "unconfigured", latencyMs: 0 };
    g[GLOBAL_HEALTH_CACHE_KEY] = snapshot;
  } else {
    const ping = await pingDatabase(2_500);
    snapshot = {
      checkedAt: now,
      db: ping.ok ? "ok" : "error",
      latencyMs: ping.latencyMs,
    };
    g[GLOBAL_HEALTH_CACHE_KEY] = snapshot;
  }

  const healthy = snapshot.db !== "error";
  return NextResponse.json(
    {
      ok: healthy,
      status: healthy ? "healthy" : "degraded",
      db: snapshot.db,
      latencyMs: snapshot.latencyMs,
      timestamp: new Date(snapshot.checkedAt).toISOString(),
    },
    {
      status: healthy ? 200 : 503,
      headers: { "Cache-Control": "no-store" },
    }
  );
}
