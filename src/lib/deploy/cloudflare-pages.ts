export interface CloudflareDeployConfig {
  accountId?: string;
  apiToken?: string;
  projectName: string;
}

export interface CloudflareDeployResult {
  ok: boolean;
  status: "deployed" | "unconfigured" | "error";
  deploymentId?: string;
  url?: string;
  message: string;
}

export async function deployToCloudflarePages(
  config: CloudflareDeployConfig,
  assets: Record<string, string>
): Promise<CloudflareDeployResult> {
  const accountId = (config.accountId || process.env.CLOUDFLARE_ACCOUNT_ID || "").trim();
  const apiToken = (config.apiToken || process.env.CLOUDFLARE_API_TOKEN || "").trim();
  if (!accountId || !apiToken) {
    return {
      ok: false,
      status: "unconfigured",
      message: "CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are not configured. Provide your BYO-Cloudflare credentials to deploy.",
    };
  }

  const form = new FormData();
  for (const [path, content] of Object.entries(assets)) {
    const cleanPath = path.replace(/^\/+/, "");
    form.append(cleanPath, new Blob([content], { type: "text/plain" }), cleanPath);
  }

  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/pages/projects/${encodeURIComponent(config.projectName)}/deployments`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${apiToken}` },
      body: form,
    }
  );
  const data = (await res.json().catch(() => null)) as {
    success?: boolean;
    result?: { id?: string; url?: string };
    errors?: Array<{ message?: string }>;
  } | null;

  if (!res.ok || !data?.success) {
    return {
      ok: false,
      status: "error",
      message: data?.errors?.[0]?.message || `Cloudflare Pages API returned HTTP ${res.status}`,
    };
  }

  return {
    ok: true,
    status: "deployed",
    deploymentId: data.result?.id,
    url: data.result?.url || `https://${config.projectName}.pages.dev`,
    message: "Deployed to Cloudflare Pages.",
  };
}
