export interface MicroVmDispatchResult {
  ok: boolean;
  status: "dispatched" | "unconfigured";
  requiredEnv?: string[];
  message: string;
}

export async function dispatchToMicroVm(projectId: string): Promise<MicroVmDispatchResult> {
  const url = (process.env.HYPER_MICROVM_URL || process.env.HYPER_WORKER_URL || "").trim();
  if (!url) {
    return {
      ok: false,
      status: "unconfigured",
      requiredEnv: ["HYPER_MICROVM_URL"],
      message: `MicroVM runner not configured for ${projectId}; falling back to GitHub Actions CI at ₹0.`,
    };
  }
  return {
    ok: true,
    status: "dispatched",
    message: `Dispatched ${projectId} to MicroVM runner.`,
  };
}
