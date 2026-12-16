export interface DunningState {
  orderId: string;
  attemptCount: number;
  maxAttempts: number;
  nextRetryAt: string | null;
  status: "retrying" | "grace_period" | "suspended";
}

export function computeNextDunningState(
  orderId: string,
  currentAttempts: number,
  maxAttempts = 3
): DunningState {
  const attemptCount = currentAttempts + 1;
  if (attemptCount >= maxAttempts) {
    return {
      orderId,
      attemptCount,
      maxAttempts,
      nextRetryAt: null,
      status: "suspended",
    };
  }
  const hours = attemptCount * 24;
  return {
    orderId,
    attemptCount,
    maxAttempts,
    nextRetryAt: new Date(Date.now() + hours * 3600_000).toISOString(),
    status: attemptCount === 1 ? "retrying" : "grace_period",
  };
}
