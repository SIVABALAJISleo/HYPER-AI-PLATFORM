import { sql } from "drizzle-orm";
import { getDb, isDatabaseConfigured } from "@/db";

const GLOBAL_ENSURED_KEY = "__hyper_enterprise_schema_ensured__";
const GLOBAL_PROMISE_KEY = "__hyper_enterprise_schema_promise__";

/**
 * Ensures enterprise governance, SSO/SCIM, multiplayer cursor, security memory,
 * and billing rollover columns/tables exist idempotently without requiring a separate manual push first.
 */
export async function ensureEnterpriseSchema(): Promise<void> {
  if (!isDatabaseConfigured()) return;

  const g = globalThis as unknown as Record<string, unknown>;
  if (g[GLOBAL_ENSURED_KEY] === true) return;
  if (g[GLOBAL_PROMISE_KEY]) {
    await (g[GLOBAL_PROMISE_KEY] as Promise<void>);
    return;
  }

  const promise = (async () => {
    const db = getDb();
    await db.execute(sql`
      ALTER TABLE workspaces
        ADD COLUMN IF NOT EXISTS sso_enabled boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS sso_domain text,
        ADD COLUMN IF NOT EXISTS sso_entity_id text,
        ADD COLUMN IF NOT EXISTS sso_sso_url text,
        ADD COLUMN IF NOT EXISTS sso_certificate_pem text,
        ADD COLUMN IF NOT EXISTS scim_enabled boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS scim_token_hash text,
        ADD COLUMN IF NOT EXISTS internal_publish_only boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS security_scan_schedule text NOT NULL DEFAULT 'manual',
        ADD COLUMN IF NOT EXISTS last_security_sweep_at timestamptz;
    `);
    await db.execute(sql`
      ALTER TABLE user_projects
        ADD COLUMN IF NOT EXISTS visibility text NOT NULL DEFAULT 'public',
        ADD COLUMN IF NOT EXISTS security_review_priority text NOT NULL DEFAULT 'standard',
        ADD COLUMN IF NOT EXISTS last_security_score integer,
        ADD COLUMN IF NOT EXISTS last_security_scan_at timestamptz;
    `);
    await db.execute(sql`
      ALTER TABLE project_presence
        ADD COLUMN IF NOT EXISTS active_file text,
        ADD COLUMN IF NOT EXISTS cursor_line integer,
        ADD COLUMN IF NOT EXISTS cursor_column integer,
        ADD COLUMN IF NOT EXISTS selection_end_line integer,
        ADD COLUMN IF NOT EXISTS selection_end_column integer,
        ADD COLUMN IF NOT EXISTS cursor_color text NOT NULL DEFAULT '#2563eb';
    `);
    await db.execute(sql`
      ALTER TABLE user_quotas
        ADD COLUMN IF NOT EXISTS rollover_credits_balance numeric(12, 2) NOT NULL DEFAULT 0.00,
        ADD COLUMN IF NOT EXISTS monthly_credits_grant numeric(12, 2) NOT NULL DEFAULT 0.00,
        ADD COLUMN IF NOT EXISTS plan text NOT NULL DEFAULT 'free',
        ADD COLUMN IF NOT EXISTS billing_cycle_start timestamptz;
    `);
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS security_memories (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        vcaas_project_id text,
        rule text NOT NULL,
        file_pattern text NOT NULL DEFAULT '*',
        status text NOT NULL DEFAULT 'accepted-risk',
        note text NOT NULL,
        created_by_user_id text REFERENCES "user"(id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );
    `);
    await db.execute(sql`
      CREATE INDEX IF NOT EXISTS security_memories_ws_idx ON security_memories(workspace_id);
      CREATE INDEX IF NOT EXISTS security_memories_proj_idx ON security_memories(vcaas_project_id);
    `);
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS security_sweeps (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        vcaas_project_id text NOT NULL,
        scan_type text NOT NULL DEFAULT 'scheduled-deep',
        status text NOT NULL DEFAULT 'completed',
        score integer NOT NULL DEFAULT 100,
        critical_count integer NOT NULL DEFAULT 0,
        warning_count integer NOT NULL DEFAULT 0,
        pii_count integer NOT NULL DEFAULT 0,
        credits_charged numeric(12, 2) NOT NULL DEFAULT 0.00,
        findings_json jsonb NOT NULL DEFAULT '[]'::jsonb,
        summary text,
        triggered_by_user_id text REFERENCES "user"(id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );
    `);
    await db.execute(sql`
      CREATE INDEX IF NOT EXISTS security_sweeps_ws_created_idx ON security_sweeps(workspace_id, created_at);
      CREATE INDEX IF NOT EXISTS security_sweeps_proj_created_idx ON security_sweeps(vcaas_project_id, created_at);
    `);
    await db.execute(sql`
      ALTER TABLE local_project_snapshots
        ADD COLUMN IF NOT EXISTS meta_json jsonb,
        ADD COLUMN IF NOT EXISTS versions_json jsonb,
        ADD COLUMN IF NOT EXISTS uploads_json jsonb;
    `);
    g[GLOBAL_ENSURED_KEY] = true;
  })()
    .catch((err) => {
      g[GLOBAL_PROMISE_KEY] = undefined;
      console.warn("[db] ensureEnterpriseSchema warning:", err instanceof Error ? err.message : err);
    });

  g[GLOBAL_PROMISE_KEY] = promise;
  await promise;
}
