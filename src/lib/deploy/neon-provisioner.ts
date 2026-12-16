export interface NeonProvisionResult {
  ok: boolean;
  status: "provisioned" | "unconfigured" | "error";
  neonProjectId?: string;
  connectionUri?: string;
  message: string;
}

export async function provisionNeonDatabase(
  projectName: string,
  byoApiKey?: string
): Promise<NeonProvisionResult> {
  const apiKey = (byoApiKey || process.env.NEON_API_KEY || "").trim();
  if (!apiKey) {
    return {
      ok: false,
      status: "unconfigured",
      message: "NEON_API_KEY is not configured. Provide your BYO-Neon API key to provision an isolated cloud PostgreSQL database.",
    };
  }

  const res = await fetch("https://console.neon.tech/api/v2/projects", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      project: {
        name: projectName,
        pg_version: 16,
      },
    }),
  });

  const data = (await res.json().catch(() => null)) as {
    project?: { id?: string };
    connection_uris?: Array<{ connection_uri?: string }>;
    message?: string;
  } | null;

  if (!res.ok || !data?.project?.id) {
    return {
      ok: false,
      status: "error",
      message: data?.message || `Neon API returned HTTP ${res.status}`,
    };
  }

  return {
    ok: true,
    status: "provisioned",
    neonProjectId: data.project.id,
    connectionUri: data.connection_uris?.[0]?.connection_uri,
    message: "Provisioned isolated Neon PostgreSQL database.",
  };
}
