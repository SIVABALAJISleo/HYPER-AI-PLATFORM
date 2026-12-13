import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { NextResponse } from "next/server";

export type RateLimitScope = "auth" | "vcaas-read" | "vcaas-write" | "admin-write" | "health";

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  reset: number;
  retryAfterSeconds: number;
}

const SCOPE_CONFIG: Record<RateLimitScope, { requests: number; windowMs: number; windowText: "60 s"; prefix: string }> = {
  auth: { requests: 20, windowMs: 60_000, windowText: "60 s", prefix: "creable:rl:auth" },
  "vcaas-read": { requests: 120, windowMs: 60_000, windowText: "60 s", prefix: "creable:rl:vcaas:read" },
  "vcaas-write": { requests: 20, windowMs: 60_000, windowText: "60 s", prefix: "creable:rl:vcaas:write" },
  "admin-write": { requests: 30, windowMs: 60_000, windowText: "60 s", prefix: "creable:rl:admin:write" },
  health: { requests: 120, windowMs: 60_000, windowText: "60 s", prefix: "creable:rl:health" },
};

export const MAX_MEMORY_KEYS = 10_000;
const PRUNE_INTERVAL_MS = 30_000;
const UPSTASH_TIMEOUT_MS = 1_200;

const GLOBAL_LIMITERS_KEY = "__creable_upstash_limiters__";
const GLOBAL_MEM_KEY = "__creable_memory_ratelimit__";
const GLOBAL_MEM_PRUNE_KEY = "__creable_memory_ratelimit_pruned__";

function getUpstashCredentials(): { url: string; token: string } | null {
  const url = (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "").trim();
  const token = (process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "").trim();
  if (!url || !token) return null;
  return { url, token };
}

function getUpstashLimiter(scope: RateLimitScope): Ratelimit | null {
  const creds = getUpstashCredentials();
  if (!creds) return null;
  const g = globalThis as unknown as Record<string, Partial<Record<RateLimitScope, Ratelimit>> | undefined>;
  if (!g[GLOBAL_LIMITERS_KEY]) g[GLOBAL_LIMITERS_KEY] = {};
  const map = g[GLOBAL_LIMITERS_KEY]!;
  if (!map[scope]) {
    const redis = new Redis(creds);
    const cfg = SCOPE_CONFIG[scope];
    map[scope] = new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(cfg.requests, cfg.windowText),
      prefix: cfg.prefix,
      analytics: false,
    });
  }
  return map[scope]!;
}

function pruneMemoryStore(store: Map<string, number[]>, now: number, windowMs: number): void {
  const cutoff = now - windowMs;
  for (const [k, times] of store.entries()) {
    const latest = times[times.length - 1] ?? 0;
    if (latest <= cutoff) {
      store.delete(k);
    }
  }
}

function memoryLimit(scope: RateLimitScope, identifier: string): RateLimitResult {
  const cfg = SCOPE_CONFIG[scope];
  const now = Date.now();
  const g = globalThis as unknown as {
    [GLOBAL_MEM_KEY]?: Map<string, number[]>;
    [GLOBAL_MEM_PRUNE_KEY]?: number;
  };
  if (!g[GLOBAL_MEM_KEY]) g[GLOBAL_MEM_KEY] = new Map();
  const store = g[GLOBAL_MEM_KEY]!;
  const lastPrunedAt = g[GLOBAL_MEM_PRUNE_KEY] ?? 0;

  if (now - lastPrunedAt >= PRUNE_INTERVAL_MS || store.size >= MAX_MEMORY_KEYS) {
    pruneMemoryStore(store, now, cfg.windowMs);
    g[GLOBAL_MEM_PRUNE_KEY] = now;
  }

  const key = `${scope}:${identifier}`;
  const cutoff = now - cfg.windowMs;
  const timestamps = (store.get(key) || []).filter((t) => t > cutoff);

  // Refresh insertion order so evicting from the front removes least-recently-seen keys.
  store.delete(key);
  while (store.size >= MAX_MEMORY_KEYS) {
    const oldestKey = store.keys().next().value;
    if (!oldestKey) break;
    store.delete(oldestKey);
  }

  if (timestamps.length >= cfg.requests) {
    const oldest = timestamps[0] || now;
    const reset = oldest + cfg.windowMs;
    const retryAfterSeconds = Math.max(1, Math.ceil((reset - now) / 1000));
    store.set(key, timestamps);
    return {
      allowed: false,
      limit: cfg.requests,
      remaining: 0,
      reset,
      retryAfterSeconds,
    };
  }

  timestamps.push(now);
  store.set(key, timestamps);
  return {
    allowed: true,
    limit: cfg.requests,
    remaining: Math.max(0, cfg.requests - timestamps.length),
    reset: now + cfg.windowMs,
    retryAfterSeconds: 0,
  };
}

async function limitWithTimeout(limiter: Ratelimit, identifier: string) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      limiter.limit(identifier),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Upstash rate limit timed out")), UPSTASH_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function applyRateLimit(scope: RateLimitScope, identifier: string): Promise<RateLimitResult> {
  const limiter = getUpstashLimiter(scope);
  if (!limiter) {
    return memoryLimit(scope, identifier);
  }

  try {
    const res = await limitWithTimeout(limiter, identifier);
    const retryAfterSeconds = res.success ? 0 : Math.max(1, Math.ceil((res.reset - Date.now()) / 1000));
    return {
      allowed: res.success,
      limit: res.limit,
      remaining: res.remaining,
      reset: res.reset,
      retryAfterSeconds,
    };
  } catch (err) {
    console.warn("[rate-limit] Upstash error, falling back to in-memory limiter:", err);
    return memoryLimit(scope, identifier);
  }
}

export function rateLimitExceededResponse(result: RateLimitResult): NextResponse {
  return NextResponse.json(
    {
      ok: false,
      error: `Too many requests. Try again in ${result.retryAfterSeconds}s.`,
      code: "RATE_LIMITED",
      upstreamCode: "RATE_LIMIT_EXCEEDED",
      data: null,
    },
    {
      status: 429,
      headers: {
        "Retry-After": String(result.retryAfterSeconds),
        "X-RateLimit-Limit": String(result.limit),
        "X-RateLimit-Remaining": String(result.remaining),
        "X-RateLimit-Reset": String(result.reset),
        "Cache-Control": "no-store",
      },
    }
  );
}
