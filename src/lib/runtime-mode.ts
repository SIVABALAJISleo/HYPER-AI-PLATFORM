export interface RuntimeModeStatus {
  mode: "free-customer-system" | "managed-zero-setup" | "hybrid";
  managedHosting: boolean;
  managedDb: boolean;
  managedLlmPool: boolean;
  microVmFallback: boolean;
}

export function resolveRuntimeMode(): RuntimeModeStatus {
  const managedHosting = Boolean(
    process.env.CF_DISPATCH_NAMESPACE &&
      (process.env.CF_ACCOUNT_ID || process.env.CLOUDFLARE_ACCOUNT_ID) &&
      (process.env.CF_API_TOKEN || process.env.CLOUDFLARE_API_TOKEN)
  );
  const managedDb = Boolean(process.env.NEON_PLATFORM_API_KEY);
  const managedLlmPool = process.env.HYPER_MANAGED_LLM_ENABLED === "true";
  const microVmFallback = Boolean(process.env.HYPER_MICROVM_URL || process.env.HYPER_WORKER_URL);

  const anyManaged = managedHosting || managedDb || managedLlmPool;
  const allManaged = managedHosting && managedDb && managedLlmPool;

  return {
    mode: allManaged ? "managed-zero-setup" : anyManaged ? "hybrid" : "free-customer-system",
    managedHosting,
    managedDb,
    managedLlmPool,
    microVmFallback,
  };
}
