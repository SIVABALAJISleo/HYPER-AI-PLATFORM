export interface R2UploadConfig {
  accountId?: string;
  bucket?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
}

export function getR2Status(config: R2UploadConfig = {}): {
  configured: boolean;
  status: "configured" | "unconfigured";
  bucket?: string;
} {
  const accountId = (config.accountId || process.env.R2_ACCOUNT_ID || "").trim();
  const bucket = (config.bucket || process.env.R2_BUCKET || "").trim();
  const accessKeyId = (config.accessKeyId || process.env.R2_ACCESS_KEY_ID || "").trim();
  const secretAccessKey = (config.secretAccessKey || process.env.R2_SECRET_ACCESS_KEY || "").trim();

  if (!accountId || !bucket || !accessKeyId || !secretAccessKey) {
    return { configured: false, status: "unconfigured" };
  }
  return { configured: true, status: "configured", bucket };
}
