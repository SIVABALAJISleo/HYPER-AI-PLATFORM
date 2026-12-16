export interface EcosystemConnectorStatus {
  id: "aikido" | "wiz" | "databricks" | "google-workspace";
  status: "configured" | "unconfigured";
  requiredEnv: string[];
}

export function getCommercialEcosystemStatuses(): EcosystemConnectorStatus[] {
  const defs: Array<{ id: EcosystemConnectorStatus["id"]; env: string[] }> = [
    { id: "aikido", env: ["AIKIDO_CLIENT_ID", "AIKIDO_CLIENT_SECRET"] },
    { id: "wiz", env: ["WIZ_CLIENT_ID", "WIZ_CLIENT_SECRET"] },
    { id: "databricks", env: ["DATABRICKS_HOST", "DATABRICKS_TOKEN"] },
    { id: "google-workspace", env: ["GOOGLE_WORKSPACE_CLIENT_ID", "GOOGLE_WORKSPACE_CLIENT_SECRET"] },
  ];

  return defs.map((d) => {
    const missing = d.env.filter((k) => !(process.env[k] || "").trim());
    return {
      id: d.id,
      status: missing.length === 0 ? "configured" : "unconfigured",
      requiredEnv: missing,
    };
  });
}
