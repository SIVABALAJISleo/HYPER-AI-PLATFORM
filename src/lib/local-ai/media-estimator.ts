export interface CostEstimate {
  estimatedCredits: number;
  estimatedTokens: number;
  tier: "chat" | "plan" | "build";
}

export function estimateRunCost(params: {
  mode: "chat" | "plan" | "build";
  fileCount: number;
  hasMediaAttachment?: boolean;
}): CostEstimate {
  const baseCredits = params.mode === "chat" ? 0 : params.mode === "plan" ? 1 : 3;
  const extra = params.hasMediaAttachment ? 1 : 0;
  return {
    estimatedCredits: baseCredits + extra,
    estimatedTokens: Math.max(800, params.fileCount * 450),
    tier: params.mode,
  };
}
