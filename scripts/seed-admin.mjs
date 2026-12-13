import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import { hashPassword } from "better-auth/crypto";

function loadEnvLocal() {
  const envPath = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

async function main() {
  loadEnvLocal();

  const databaseUrl = (process.env.DATABASE_URL || "").trim();
  const email = (process.env.ADMIN_SEED_EMAIL || "").trim().toLowerCase();
  const password = process.env.ADMIN_SEED_PASSWORD || "";
  const name = (process.env.ADMIN_SEED_NAME || "Hyper Admin").trim();
  const creditsNum = Number(process.env.ADMIN_SEED_CREDITS || "1000");
  const targetCredits = Number.isFinite(creditsNum) && creditsNum >= 0 ? creditsNum.toFixed(2) : "1000.00";

  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required to seed the admin account.");
  }
  if (!email) {
    throw new Error("ADMIN_SEED_EMAIL is required to seed the admin account.");
  }
  if (!password || password.length < 8) {
    throw new Error("ADMIN_SEED_PASSWORD (at least 8 characters) is required to seed the admin account.");
  }

  const passwordHash = await hashPassword(password);
  const pool = new Pool({ connectionString: databaseUrl, max: 2 });
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const existingUserRes = await client.query(
      `SELECT id FROM "user" WHERE lower(email) = $1 LIMIT 1`,
      [email]
    );

    let userId;
    if (existingUserRes.rows.length > 0) {
      userId = existingUserRes.rows[0].id;
      await client.query(
        `UPDATE "user"
         SET email_verified = true, role = 'admin', banned = false, updated_at = NOW()
         WHERE id = $1`,
        [userId]
      );
    } else {
      userId = crypto.randomUUID();
      await client.query(
        `INSERT INTO "user" (id, name, email, email_verified, role, banned, created_at, updated_at)
         VALUES ($1, $2, $3, true, 'admin', false, NOW(), NOW())`,
        [userId, name, email]
      );
    }

    const existingAccountRes = await client.query(
      `SELECT id FROM "account" WHERE user_id = $1 AND provider_id = 'credential' LIMIT 1`,
      [userId]
    );

    if (existingAccountRes.rows.length > 0) {
      await client.query(
        `UPDATE "account"
         SET account_id = $2, password = $3, updated_at = NOW()
         WHERE id = $1`,
        [existingAccountRes.rows[0].id, userId, passwordHash]
      );
    } else {
      await client.query(
        `INSERT INTO "account" (id, account_id, provider_id, user_id, password, created_at, updated_at)
         VALUES ($1, $2, 'credential', $2, $3, NOW(), NOW())`,
        [crypto.randomUUID(), userId, passwordHash]
      );
    }

    const quotaRes = await client.query(
      `INSERT INTO user_quotas (user_id, credits_balance, free_credits_granted, updated_at)
       VALUES ($1, $2::numeric, true, NOW())
       ON CONFLICT (user_id) DO UPDATE
         SET credits_balance = GREATEST(user_quotas.credits_balance, EXCLUDED.credits_balance),
             free_credits_granted = true,
             updated_at = NOW()
       RETURNING credits_balance`,
      [userId, targetCredits]
    );

    const balanceAfter = quotaRes.rows[0].credits_balance;
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, target_user_id, action, resource_type, resource_id, details, created_at)
       VALUES ($1, $1, 'admin.seed', 'user', $1, $2::jsonb, NOW())`,
      [userId, JSON.stringify({ email, creditsBalance: Number(balanceAfter) })]
    );

    await client.query("COMMIT");
    console.log(`Seeded admin account: ${email} (role=admin, emailVerified=true, credits=${balanceAfter})`);
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error("[seed-admin] Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
