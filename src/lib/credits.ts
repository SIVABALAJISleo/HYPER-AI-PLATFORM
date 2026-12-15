import crypto from "node:crypto";
import { and, eq, gt, gte, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { creditLedger, user, userQuotas } from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";

export const DEFAULT_STAGE1_FREE_CREDITS = 5;

export function getFreeCreditsAllowance(): number {
  const raw = Number(process.env.FREE_CREDITS_ALLOWANCE ?? DEFAULT_STAGE1_FREE_CREDITS);
  return Number.isFinite(raw) && raw > 0 ? Math.round(raw * 100) / 100 : DEFAULT_STAGE1_FREE_CREDITS;
}

export function formatCreditNumeric(amount: number): string {
  return (Math.round(amount * 100) / 100).toFixed(2);
}

export function parseCreditNumeric(value: string | number | null | undefined): number {
  const num = Number(value ?? 0);
  return Number.isFinite(num) ? Math.round(num * 100) / 100 : 0;
}

/**
 * Resolve how many user credits a `/api/vcaas/*` call should atomically reserve
 * before forwarding to Totalum. Returns `0` for free read-only routes.
 */
export function resolveVcaasCreditCost(
  method: string,
  pathSegments: string[],
  bodyJson?: Record<string, unknown> | null
): number {
  const upper = method.toUpperCase();
  const joined = pathSegments.join("/");

  if (upper === "POST" && joined === "projects/launch") return 3;
  if (upper === "POST" && joined === "projects") return 2;

  if (pathSegments[0] === "projects" && pathSegments[1]) {
    const sub = pathSegments.slice(2).join("/");
    if (upper === "POST" && sub === "agent/start") {
      const mode = typeof bodyJson?.mode === "string" ? bodyJson.mode : "build";
      if (mode === "chat") return 0;
      if (mode === "plan") return 1;
      return 3;
    }
    if (upper === "POST" && sub === "deployments/deploy") return 1;
    if (upper === "POST" && /^versions\/[^/]+\/recover$/.test(sub)) return 2;
    if (upper === "PUT" && sub === "files/content") return 1;
    if (upper === "POST" && sub === "rebuild") return 1;
    if (upper === "POST" && sub === "export") return 2;
    if (upper === "POST" && sub === "import") return 6;
  }

  return 0;
}

const ROLLOVER_PERIOD_MS = 30 * 24 * 60 * 60 * 1000;

export function computeMonthlyRolloverState(params: {
  currentBalance: number;
  monthlyGrant: number;
  billingCycleStart: Date;
  now?: Date;
}): { due: boolean; rolloverCarry: number; nextBalance: number; nextCycleStart: Date } {
  const now = params.now ?? new Date();
  if (params.monthlyGrant <= 0 || now.getTime() - params.billingCycleStart.getTime() < ROLLOVER_PERIOD_MS) {
    return {
      due: false,
      rolloverCarry: 0,
      nextBalance: params.currentBalance,
      nextCycleStart: params.billingCycleStart,
    };
  }
  const maxCarryCap = Math.round(params.monthlyGrant * 2 * 100) / 100;
  const rolloverCarry = Math.round(Math.min(Math.max(params.currentBalance, 0), maxCarryCap) * 100) / 100;
  const nextBalance = Math.round((rolloverCarry + params.monthlyGrant) * 100) / 100;

  let cycleMs = params.billingCycleStart.getTime();
  while (now.getTime() - cycleMs >= ROLLOVER_PERIOD_MS) {
    cycleMs += ROLLOVER_PERIOD_MS;
  }
  return {
    due: true,
    rolloverCarry,
    nextBalance,
    nextCycleStart: new Date(cycleMs),
  };
}

export async function applyMonthlyCreditRolloverIfDue(userId: string): Promise<{
  rolledOver: boolean;
  creditsBalance: number;
  rolloverCreditsBalance: number;
}> {
  const db = getDb();
  return db.transaction(async (tx) => {
    const locked = await tx.execute(
      sql`SELECT credits_balance, rollover_credits_balance, monthly_credits_grant, plan, billing_cycle_start
          FROM user_quotas WHERE user_id = ${userId} FOR UPDATE`
    );
    const row = locked.rows[0] as
      | {
          credits_balance?: string;
          rollover_credits_balance?: string;
          monthly_credits_grant?: string;
          plan?: string;
          billing_cycle_start?: string | Date | null;
        }
      | undefined;
    if (!row || !row.billing_cycle_start) {
      return {
        rolledOver: false,
        creditsBalance: parseCreditNumeric(row?.credits_balance),
        rolloverCreditsBalance: parseCreditNumeric(row?.rollover_credits_balance),
      };
    }

    const monthlyGrant = parseCreditNumeric(row.monthly_credits_grant);
    const current = parseCreditNumeric(row.credits_balance);
    const cycleStart = new Date(row.billing_cycle_start);
    const calc = computeMonthlyRolloverState({
      currentBalance: current,
      monthlyGrant,
      billingCycleStart: cycleStart,
    });

    if (!calc.due || (row.plan || "free") === "free") {
      return {
        rolledOver: false,
        creditsBalance: current,
        rolloverCreditsBalance: parseCreditNumeric(row.rollover_credits_balance),
      };
    }

    const nextStr = formatCreditNumeric(calc.nextBalance);
    const carryStr = formatCreditNumeric(calc.rolloverCarry);
    const cycleRef = `rollover:${userId}:${calc.nextCycleStart.toISOString().slice(0, 10)}`;

    const existing = await tx
      .select({ id: creditLedger.id })
      .from(creditLedger)
      .where(eq(creditLedger.referenceId, cycleRef))
      .limit(1);

    if (existing.length > 0) {
      return {
        rolledOver: false,
        creditsBalance: current,
        rolloverCreditsBalance: parseCreditNumeric(row.rollover_credits_balance),
      };
    }

    await tx
      .update(userQuotas)
      .set({
        creditsBalance: nextStr,
        rolloverCreditsBalance: carryStr,
        billingCycleStart: calc.nextCycleStart,
        updatedAt: new Date(),
      })
      .where(eq(userQuotas.userId, userId));

    const deltaVal = Math.round((calc.nextBalance - current) * 100) / 100;
    const deltaStr = deltaVal >= 0 ? formatCreditNumeric(deltaVal) : `-${formatCreditNumeric(Math.abs(deltaVal))}`;

    await tx.insert(creditLedger).values({
      userId,
      delta: deltaStr,
      balanceAfter: nextStr,
      kind: "monthly_rollover",
      reason: `Automated monthly credit rollover (${row.plan}, carried ${carryStr})`,
      referenceId: cycleRef,
      metadata: { plan: row.plan, monthlyGrant, rolloverCarry: calc.rolloverCarry },
    });

    await recordAuditLog(
      {
        actorUserId: userId,
        targetUserId: userId,
        action: "billing.monthly_rollover",
        resourceType: "user_quotas",
        resourceId: userId,
        details: { plan: row.plan, carried: calc.rolloverCarry, monthlyGrant, balanceAfter: calc.nextBalance },
      },
      tx
    );

    return {
      rolledOver: true,
      creditsBalance: calc.nextBalance,
      rolloverCreditsBalance: calc.rolloverCarry,
    };
  });
}

export async function getUserQuota(userId: string): Promise<{
  creditsBalance: number;
  rolloverCreditsBalance: number;
  monthlyCreditsGrant: number;
  plan: string;
  freeCreditsGranted: boolean;
}> {
  const db = getDb();
  const [row] = await db.select().from(userQuotas).where(eq(userQuotas.userId, userId)).limit(1);
  if (!row) {
    return {
      creditsBalance: 0,
      rolloverCreditsBalance: 0,
      monthlyCreditsGrant: 0,
      plan: "free",
      freeCreditsGranted: false,
    };
  }

  const monthlyGrant = parseCreditNumeric(row.monthlyCreditsGrant);
  if (
    row.plan !== "free" &&
    monthlyGrant > 0 &&
    row.billingCycleStart &&
    Date.now() - row.billingCycleStart.getTime() >= ROLLOVER_PERIOD_MS
  ) {
    const rolled = await applyMonthlyCreditRolloverIfDue(userId).catch(() => null);
    if (rolled?.rolledOver) {
      return {
        creditsBalance: rolled.creditsBalance,
        rolloverCreditsBalance: rolled.rolloverCreditsBalance,
        monthlyCreditsGrant: monthlyGrant,
        plan: row.plan,
        freeCreditsGranted: row.freeCreditsGranted,
      };
    }
  }

  return {
    creditsBalance: parseCreditNumeric(row.creditsBalance),
    rolloverCreditsBalance: parseCreditNumeric(row.rolloverCreditsBalance),
    monthlyCreditsGrant: monthlyGrant,
    plan: row.plan || "free",
    freeCreditsGranted: row.freeCreditsGranted,
  };
}

/**
 * Idempotently grants the Stage 1 free credit allowance once a user's email is verified.
 */
export async function grantInitialFreeCredits(userId: string, ipAddress?: string | null): Promise<{
  granted: boolean;
  creditsBalance: number;
}> {
  const allowance = getFreeCreditsAllowance();
  const allowanceStr = formatCreditNumeric(allowance);
  const db = getDb();

  return db.transaction(async (tx) => {
    await tx
      .insert(userQuotas)
      .values({ userId, creditsBalance: "0.00", freeCreditsGranted: false })
      .onConflictDoNothing();

    const updated = await tx
      .update(userQuotas)
      .set({
        creditsBalance: sql`${userQuotas.creditsBalance} + ${allowanceStr}::numeric`,
        freeCreditsGranted: true,
        updatedAt: new Date(),
      })
      .where(and(eq(userQuotas.userId, userId), eq(userQuotas.freeCreditsGranted, false)))
      .returning({ creditsBalance: userQuotas.creditsBalance });

    if (updated.length > 0) {
      const balanceAfter = updated[0].creditsBalance;
      await tx.insert(creditLedger).values({
        userId,
        delta: allowanceStr,
        balanceAfter,
        kind: "free_grant",
        reason: "Stage 1 verified user allowance",
        referenceId: `free-grant:${userId}`,
      });
      await recordAuditLog(
        {
          actorUserId: userId,
          targetUserId: userId,
          action: "credits.free_grant",
          resourceType: "user_quotas",
          resourceId: userId,
          ipAddress: ipAddress ?? null,
          details: { amount: allowance, balanceAfter: parseCreditNumeric(balanceAfter) },
        },
        tx
      );
      return { granted: true, creditsBalance: parseCreditNumeric(balanceAfter) };
    }

    const [existing] = await tx
      .select({ creditsBalance: userQuotas.creditsBalance })
      .from(userQuotas)
      .where(eq(userQuotas.userId, userId))
      .limit(1);

    return {
      granted: false,
      creditsBalance: parseCreditNumeric(existing?.creditsBalance),
    };
  });
}

export type CreditReservationResult =
  | {
      ok: true;
      reservationId: string;
      reservedAmount: number;
      balanceAfter: number;
    }
  | {
      ok: false;
      status: 402;
      code: "INSUFFICIENT_CREDITS";
      error: string;
      balance: number;
    };

/**
 * Atomically reserves `amount` credits inside a PostgreSQL transaction using a conditional
 * UPDATE (`WHERE credits_balance > 0 AND credits_balance >= amount`), preventing double-spends
 * across concurrent requests.
 */
export async function reserveCredits(params: {
  userId: string;
  amount: number;
  reason: string;
  vcaasProjectId?: string | null;
  ipAddress?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<CreditReservationResult> {
  const amount = Math.round(params.amount * 100) / 100;
  if (amount <= 0) {
    throw new Error("Credit reservation amount must be positive.");
  }

  const amountStr = formatCreditNumeric(amount);
  const reservationId = crypto.randomUUID();
  const db = getDb();

  return db.transaction(async (tx) => {
    await tx
      .insert(userQuotas)
      .values({ userId: params.userId, creditsBalance: "0.00", freeCreditsGranted: false })
      .onConflictDoNothing();

    // Safety net: if a verified user somehow missed the post-verification hook, grant Stage 1 credits atomically.
    const [uRow] = await tx
      .select({ emailVerified: user.emailVerified })
      .from(user)
      .where(eq(user.id, params.userId))
      .limit(1);

    if (uRow?.emailVerified) {
      const allowance = getFreeCreditsAllowance();
      const allowanceStr = formatCreditNumeric(allowance);
      const granted = await tx
        .update(userQuotas)
        .set({
          creditsBalance: sql`${userQuotas.creditsBalance} + ${allowanceStr}::numeric`,
          freeCreditsGranted: true,
          updatedAt: new Date(),
        })
        .where(and(eq(userQuotas.userId, params.userId), eq(userQuotas.freeCreditsGranted, false)))
        .returning({ creditsBalance: userQuotas.creditsBalance });

      if (granted.length > 0) {
        await tx.insert(creditLedger).values({
          userId: params.userId,
          delta: allowanceStr,
          balanceAfter: granted[0].creditsBalance,
          kind: "free_grant",
          reason: "Stage 1 verified user allowance",
          referenceId: `free-grant:${params.userId}`,
        });
      }
    }

    const updated = await tx
      .update(userQuotas)
      .set({
        creditsBalance: sql`${userQuotas.creditsBalance} - ${amountStr}::numeric`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(userQuotas.userId, params.userId),
          gt(userQuotas.creditsBalance, "0"),
          gte(userQuotas.creditsBalance, amountStr)
        )
      )
      .returning({ creditsBalance: userQuotas.creditsBalance });

    if (updated.length === 0) {
      const [current] = await tx
        .select({ creditsBalance: userQuotas.creditsBalance })
        .from(userQuotas)
        .where(eq(userQuotas.userId, params.userId))
        .limit(1);
      const balance = parseCreditNumeric(current?.creditsBalance);

      return {
        ok: false,
        status: 402,
        code: "INSUFFICIENT_CREDITS",
        error:
          balance <= 0
            ? "Your credit balance is 0. Ask an administrator to add credits before running new actions."
            : `Insufficient credits: need ${amount}, current balance is ${balance}.`,
        balance,
      };
    }

    const balanceAfter = updated[0].creditsBalance;
    await tx.insert(creditLedger).values({
      userId: params.userId,
      delta: `-${amountStr}`,
      balanceAfter,
      kind: "reserve",
      reason: params.reason,
      vcaasProjectId: params.vcaasProjectId ?? null,
      referenceId: reservationId,
      metadata: params.metadata ?? null,
    });

    await recordAuditLog(
      {
        actorUserId: params.userId,
        targetUserId: params.userId,
        action: "credits.reserve",
        resourceType: "vcaas_project",
        resourceId: params.vcaasProjectId ?? null,
        ipAddress: params.ipAddress ?? null,
        details: {
          reservationId,
          amount,
          reason: params.reason,
          balanceAfter: parseCreditNumeric(balanceAfter),
        },
      },
      tx
    );

    return {
      ok: true,
      reservationId,
      reservedAmount: amount,
      balanceAfter: parseCreditNumeric(balanceAfter),
    };
  });
}

/**
 * Refunds a prior credit reservation idempotently (keyed by `reservationId`).
 */
export async function refundCredits(params: {
  userId: string;
  amount: number;
  reservationId: string;
  reason: string;
  vcaasProjectId?: string | null;
  ipAddress?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<{ refunded: boolean; balanceAfter: number }> {
  const amount = Math.round(params.amount * 100) / 100;
  if (amount <= 0) {
    throw new Error("Refund amount must be positive.");
  }

  const amountStr = formatCreditNumeric(amount);
  const db = getDb();

  return db.transaction(async (tx) => {
    // Lock the user's quota row first so concurrent refunds for the same reservation serialize cleanly.
    const locked = await tx.execute(
      sql`SELECT credits_balance FROM user_quotas WHERE user_id = ${params.userId} FOR UPDATE`
    );

    const existingRefund = await tx
      .select({ id: creditLedger.id })
      .from(creditLedger)
      .where(and(eq(creditLedger.kind, "refund"), eq(creditLedger.referenceId, params.reservationId)))
      .limit(1);

    if (existingRefund.length > 0) {
      const currentBal = parseCreditNumeric(
        (locked.rows[0] as { credits_balance?: string } | undefined)?.credits_balance
      );
      return { refunded: false, balanceAfter: currentBal };
    }

    await tx
      .insert(userQuotas)
      .values({ userId: params.userId, creditsBalance: "0.00", freeCreditsGranted: false })
      .onConflictDoNothing();

    const updated = await tx
      .update(userQuotas)
      .set({
        creditsBalance: sql`${userQuotas.creditsBalance} + ${amountStr}::numeric`,
        updatedAt: new Date(),
      })
      .where(eq(userQuotas.userId, params.userId))
      .returning({ creditsBalance: userQuotas.creditsBalance });

    const balanceAfter = updated[0].creditsBalance;
    await tx.insert(creditLedger).values({
      userId: params.userId,
      delta: amountStr,
      balanceAfter,
      kind: "refund",
      reason: params.reason,
      vcaasProjectId: params.vcaasProjectId ?? null,
      referenceId: params.reservationId,
      metadata: params.metadata ?? null,
    });

    await recordAuditLog(
      {
        actorUserId: params.userId,
        targetUserId: params.userId,
        action: "credits.refund",
        resourceType: "vcaas_project",
        resourceId: params.vcaasProjectId ?? null,
        ipAddress: params.ipAddress ?? null,
        details: {
          reservationId: params.reservationId,
          amount,
          reason: params.reason,
          balanceAfter: parseCreditNumeric(balanceAfter),
        },
      },
      tx
    );

    return { refunded: true, balanceAfter: parseCreditNumeric(balanceAfter) };
  });
}

/**
 * Admin credit adjustment (+/- delta), recorded atomically in `user_quotas`, `credit_ledger`, and `audit_logs`.
 */
export async function adjustUserCredits(params: {
  adminUserId: string;
  targetUserId: string;
  delta: number;
  reason: string;
  ipAddress?: string | null;
  kind?: string;
  referenceId?: string;
  planId?: string;
  monthlyCreditsGrant?: number;
}): Promise<{ ok: true; balanceAfter: number; alreadyApplied?: boolean } | { ok: false; error: string }> {
  const delta = Math.round(params.delta * 100) / 100;
  if (!Number.isFinite(delta) || delta === 0) {
    return { ok: false, error: "Credit delta must be a non-zero number." };
  }

  const db = getDb();
  return db.transaction(async (tx) => {
    const [targetUser] = await tx
      .select({ id: user.id })
      .from(user)
      .where(eq(user.id, params.targetUserId))
      .limit(1);

    if (!targetUser) {
      return { ok: false, error: "Target user not found." };
    }

    await tx
      .insert(userQuotas)
      .values({ userId: params.targetUserId, creditsBalance: "0.00", freeCreditsGranted: false })
      .onConflictDoNothing();

    const locked = await tx.execute(
      sql`SELECT credits_balance FROM user_quotas WHERE user_id = ${params.targetUserId} FOR UPDATE`
    );
    const current = parseCreditNumeric(
      (locked.rows[0] as { credits_balance?: string } | undefined)?.credits_balance
    );

    if (params.referenceId) {
      const existingRef = await tx
        .select({ id: creditLedger.id })
        .from(creditLedger)
        .where(eq(creditLedger.referenceId, params.referenceId))
        .limit(1);
      if (existingRef.length > 0) {
        return { ok: true, balanceAfter: current, alreadyApplied: true };
      }
    }

    const next = Math.round((current + delta) * 100) / 100;
    if (next < 0) {
      return { ok: false, error: `Adjustment would result in a negative balance (${next}).` };
    }

    const nextStr = formatCreditNumeric(next);
    const deltaStr = delta > 0 ? formatCreditNumeric(delta) : `-${formatCreditNumeric(Math.abs(delta))}`;

    const quotaUpdates: Partial<typeof userQuotas.$inferInsert> = {
      creditsBalance: nextStr,
      updatedAt: new Date(),
    };
    if (params.planId) {
      quotaUpdates.plan = params.planId;
      quotaUpdates.billingCycleStart = new Date();
    }
    if (typeof params.monthlyCreditsGrant === "number" && params.monthlyCreditsGrant > 0) {
      quotaUpdates.monthlyCreditsGrant = formatCreditNumeric(params.monthlyCreditsGrant);
    }

    await tx
      .update(userQuotas)
      .set(quotaUpdates)
      .where(eq(userQuotas.userId, params.targetUserId));

    await tx.insert(creditLedger).values({
      userId: params.targetUserId,
      delta: deltaStr,
      balanceAfter: nextStr,
      kind: params.kind || "admin_adjustment",
      reason: params.reason.trim() || "Admin credit adjustment",
      referenceId: params.referenceId || `admin:${params.adminUserId}:${Date.now()}`,
      metadata: { adminUserId: params.adminUserId },
    });

    await recordAuditLog(
      {
        actorUserId: params.adminUserId,
        targetUserId: params.targetUserId,
        action: params.kind === "stripe_purchase" ? "billing.stripe_credits" : "admin.adjust_credits",
        resourceType: "user_quotas",
        resourceId: params.targetUserId,
        ipAddress: params.ipAddress ?? null,
        details: {
          delta,
          previousBalance: current,
          balanceAfter: next,
          reason: params.reason,
          referenceId: params.referenceId ?? null,
        },
      },
      tx
    );

    return { ok: true, balanceAfter: next };
  });
}
