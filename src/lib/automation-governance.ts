/**
 * December 2026 Enterprise & Automation Governance Micro-Features:
 * - Mid-build low-credit check-in pauses
 * - Monthly credit caps on scheduled automations
 * - Selective multi-workspace publishing access checks
 * - Git large-file history cleanup scanning
 */

export interface MidBuildCreditCheckResult {
  pauseRequired: boolean;
  checkpointAction: "continue" | "confirm-or-topup";
  reason?: string;
}

export function evaluateMidBuildCreditCheckIn(params: {
  creditsRemaining: number;
  estimatedStepCost: number;
  lowCreditThreshold?: number;
}): MidBuildCreditCheckResult {
  const threshold = params.lowCreditThreshold ?? 2;
  const projected = params.creditsRemaining - params.estimatedStepCost;
  if (params.creditsRemaining <= threshold || projected < 0) {
    return {
      pauseRequired: true,
      checkpointAction: "confirm-or-topup",
      reason: `Low-credit check-in: ${params.creditsRemaining.toFixed(2)} credits remaining (next step ~${params.estimatedStepCost.toFixed(2)}). Confirm continuation or top up to avoid mid-build interruption.`,
    };
  }
  return { pauseRequired: false, checkpointAction: "continue" };
}

export interface AutomationCapCheckResult {
  allowed: boolean;
  remaining: number;
  reason?: string;
}

export function checkMonthlyAutomationCap(params: {
  monthlyCap: number | null;
  usedThisMonth: number;
  nextRunCost: number;
}): AutomationCapCheckResult {
  if (params.monthlyCap === null || params.monthlyCap === undefined) {
    return { allowed: true, remaining: Number.POSITIVE_INFINITY };
  }
  const remaining = Math.max(0, params.monthlyCap - params.usedThisMonth);
  if (params.usedThisMonth + params.nextRunCost > params.monthlyCap) {
    return {
      allowed: false,
      remaining,
      reason: `Monthly scheduled automation cap reached (${params.usedThisMonth}/${params.monthlyCap} credits used).`,
    };
  }
  return { allowed: true, remaining: remaining - params.nextRunCost };
}

export function filterSelectiveWorkspaceAccess(params: {
  visibility: "public" | "workspace" | "org-selected";
  ownerWorkspaceId: string;
  allowedWorkspaceIds?: string[];
  viewerWorkspaceIds: string[];
}): boolean {
  if (params.visibility === "public") return true;
  if (params.visibility === "workspace") {
    return params.viewerWorkspaceIds.includes(params.ownerWorkspaceId);
  }
  const allowed = new Set([params.ownerWorkspaceId, ...(params.allowedWorkspaceIds || [])]);
  return params.viewerWorkspaceIds.some((id) => allowed.has(id));
}

export interface LargeFileFinding {
  path: string;
  bytes: number;
  exceedsGitHubLimit: boolean;
}

export function findOversizedProjectFiles(
  files: Record<string, string>,
  warnBytes = 5_000_000,
  githubLimitBytes = 100_000_000
): LargeFileFinding[] {
  const results: LargeFileFinding[] = [];
  for (const [filePath, content] of Object.entries(files)) {
    const bytes = Buffer.byteLength(content, "utf8");
    if (bytes >= warnBytes) {
      results.push({
        path: filePath,
        bytes,
        exceedsGitHubLimit: bytes >= githubLimitBytes,
      });
    }
  }
  return results.sort((a, b) => b.bytes - a.bytes);
}
