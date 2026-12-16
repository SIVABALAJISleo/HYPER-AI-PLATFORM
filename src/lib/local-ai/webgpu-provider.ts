export interface WebGpuCapability {
  supported: boolean;
  reason: string;
}

export async function detectWebGpuCapability(): Promise<WebGpuCapability> {
  if (typeof navigator === "undefined" || !("gpu" in navigator)) {
    return {
      supported: false,
      reason: "WebGPU is unavailable in this environment; using cloud/BYOK router.",
    };
  }
  return {
    supported: true,
    reason: "WebGPU adapter available for local @mlc-ai/web-llm fallback.",
  };
}
