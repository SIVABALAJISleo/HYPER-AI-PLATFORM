import { attachDatabasePool } from "@vercel/functions";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { schema } from "@/db/schema";

const GLOBAL_POOL_KEY = "__creable_pg_pool__";
const GLOBAL_DB_KEY = "__creable_drizzle_db__";

export function isDatabaseConfigured(): boolean {
  return Boolean((process.env.DATABASE_URL || "").trim());
}

function getPool(): Pool {
  const connectionString = (process.env.DATABASE_URL || "").trim();
  if (!connectionString) {
    throw new Error("DATABASE_URL is not configured.");
  }

  const g = globalThis as unknown as Record<string, Pool | undefined>;
  if (!g[GLOBAL_POOL_KEY]) {
    const rawMax = Number(process.env.PG_POOL_MAX || "10");
    const maxConnections = Number.isFinite(rawMax) ? Math.min(Math.max(Math.trunc(rawMax), 2), 20) : 10;
    const pool = new Pool({
      connectionString,
      max: maxConnections,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 5_000,
      statement_timeout: 15_000,
      query_timeout: 15_000,
      keepAlive: true,
    });
    attachDatabasePool(pool);
    g[GLOBAL_POOL_KEY] = pool;
  }
  return g[GLOBAL_POOL_KEY]!;
}

export async function pingDatabase(timeoutMs = 2_500): Promise<{ ok: boolean; latencyMs: number }> {
  const started = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const pool = getPool();
    await Promise.race([
      pool.query("SELECT 1"),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("DB ping timed out")), timeoutMs);
      }),
    ]);
    return { ok: true, latencyMs: Date.now() - started };
  } catch {
    return { ok: false, latencyMs: Date.now() - started };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export type AppDb = NodePgDatabase<typeof schema>;

export function getDb(): AppDb {
  const g = globalThis as unknown as Record<string, AppDb | undefined>;
  if (!g[GLOBAL_DB_KEY]) {
    g[GLOBAL_DB_KEY] = drizzle(getPool(), { schema });
  }
  return g[GLOBAL_DB_KEY]!;
}
