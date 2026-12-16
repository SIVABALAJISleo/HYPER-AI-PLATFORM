import { PGlite } from "@electric-sql/pglite";

export interface PgliteQueryResult {
  rows: Record<string, unknown>[];
  fields: Array<{ name: string; dataTypeID: number }>;
  affectedRows?: number;
}

const instances = new Map<string, PGlite>();

export async function getProjectPglite(projectId: string): Promise<PGlite> {
  const existing = instances.get(projectId);
  if (existing) return existing;

  const dataDir =
    typeof window !== "undefined" ? `idb://hyper-pglite-${projectId}` : undefined;
  const db = new PGlite(dataDir);
  await db.waitReady;
  await db.exec(`
    CREATE TABLE IF NOT EXISTS _hyper_migrations (
      id SERIAL PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  instances.set(projectId, db);
  return db;
}

export async function runProjectSql(
  projectId: string,
  sql: string,
  params: unknown[] = []
): Promise<PgliteQueryResult> {
  const db = await getProjectPglite(projectId);
  const res = await db.query<Record<string, unknown>>(sql, params);
  return {
    rows: res.rows,
    fields: res.fields,
    affectedRows: res.affectedRows,
  };
}

export async function applyProjectMigration(
  projectId: string,
  migrationName: string,
  sql: string
): Promise<{ applied: boolean; alreadyApplied: boolean }> {
  const db = await getProjectPglite(projectId);
  const check = await db.query<{ name: string }>(
    `SELECT name FROM _hyper_migrations WHERE name = $1 LIMIT 1`,
    [migrationName]
  );
  if (check.rows.length > 0) {
    return { applied: false, alreadyApplied: true };
  }
  await db.exec(sql);
  await db.query(`INSERT INTO _hyper_migrations (name) VALUES ($1)`, [
    migrationName,
  ]);
  return { applied: true, alreadyApplied: false };
}

export async function listProjectTables(projectId: string): Promise<string[]> {
  const res = await runProjectSql(
    projectId,
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename != '_hyper_migrations' ORDER BY tablename`
  );
  return res.rows.map((r) => String(r.tablename));
}

export async function executeSql(
  projectId: string,
  sql: string
): Promise<{
  rows: Record<string, unknown>[];
  fields: Array<{ name: string; dataTypeID: number }>;
  durationMs: number;
  error: string | null;
}> {
  const started = Date.now();
  try {
    const res = await runProjectSql(projectId, sql);
    return {
      rows: res.rows,
      fields: res.fields,
      durationMs: Date.now() - started,
      error: null,
    };
  } catch (err) {
    return {
      rows: [],
      fields: [],
      durationMs: Date.now() - started,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export const listTables = listProjectTables;

export async function exportSqlDump(projectId: string): Promise<string> {
  const tables = await listProjectTables(projectId);
  const chunks: string[] = [`-- HYPER PGlite SQL Dump for ${projectId}`];
  for (const table of tables) {
    const res = await runProjectSql(projectId, `SELECT * FROM "${table.replace(/"/g, '""')}"`);
    chunks.push(`-- Table: ${table} (${res.rows.length} rows)`);
  }
  return chunks.join("\n");
}
