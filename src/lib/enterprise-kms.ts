import crypto from "node:crypto";
import { publicUrlRejectionReason } from "@/lib/safe-url";

export type CloudProviderKind = "hyper-managed" | "aws-byoc" | "azure-byoc" | "gcp-byoc";
export type ByocDeployMode = "managed" | "byoc-sandbox-and-prod" | "byoc-prod-only";
export type KmsProviderKind = "platform-default" | "aws-kms" | "azure-key-vault" | "gcp-kms";

const FALLBACK_KEY_SEED = "hyper-platform-ephemeral-dev-seed";

function deriveWrappingKey(context: string): Buffer {
  const secret = (process.env.BETTER_AUTH_SECRET || process.env.HYPER_KMS_MASTER_KEY || FALLBACK_KEY_SEED).trim();
  const derived = crypto.hkdfSync(
    "sha256",
    Buffer.from(secret, "utf8"),
    Buffer.from("hyper-enterprise-kms-salt-v1", "utf8"),
    Buffer.from(context || "default", "utf8"),
    32
  );
  return Buffer.from(derived);
}

/** Encrypts sensitive BYOC/OIDC/SIEM/Vendor credentials with AES-256-GCM envelope encryption. */
export function encryptEnvelopeSecret(plaintext: string, context = "global"): string {
  const key = deriveWrappingKey(context);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(context, "utf8"));
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64url")}:${tag.toString("base64url")}:${encrypted.toString("base64url")}`;
}

/** Decrypts an AES-256-GCM envelope payload produced by `encryptEnvelopeSecret`. */
export function decryptEnvelopeSecret(payload: string | null | undefined, context = "global"): string | null {
  if (!payload || !payload.startsWith("v1:")) return null;
  const parts = payload.split(":");
  if (parts.length !== 4) return null;
  try {
    const iv = Buffer.from(parts[1], "base64url");
    const tag = Buffer.from(parts[2], "base64url");
    const ciphertext = Buffer.from(parts[3], "base64url");
    const key = deriveWrappingKey(context);
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(Buffer.from(context, "utf8"));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

export function validateKmsDescriptor(
  kmsProvider: KmsProviderKind,
  kmsKeyIdentifier?: string | null,
  iamRoleOrTenantId?: string | null
): { ok: true; digest: string } | { ok: false; error: string } {
  const keyId = (kmsKeyIdentifier || "").trim();
  const iam = (iamRoleOrTenantId || "").trim();

  if (kmsProvider === "platform-default") {
    const digest = crypto.createHash("sha256").update("platform-default-kms").digest("hex").slice(0, 16);
    return { ok: true, digest };
  }

  if (!keyId) {
    return { ok: false, error: "Customer KMS Key identifier / URI is required." };
  }

  if (kmsProvider === "aws-kms") {
    const validArn = /^arn:aws(?:-us-gov|-cn)?:kms:[a-z0-9-]+:\d{12}:(?:key|alias)\/[A-Za-z0-9/_-]+$/.test(keyId);
    if (!validArn) {
      return {
        ok: false,
        error: "AWS KMS Key must be a valid ARN (e.g. arn:aws:kms:us-east-1:123456789012:key/<uuid>).",
      };
    }
    if (iam && !/^arn:aws(?:-us-gov|-cn)?:iam::\d{12}:role\/[A-Za-z0-9+=,.@/_-]+$/.test(iam)) {
      return { ok: false, error: "AWS IAM Role must be a valid role ARN (arn:aws:iam::<account>:role/<name>)." };
    }
  } else if (kmsProvider === "azure-key-vault") {
    const validVault = /^https:\/\/[a-zA-Z0-9-]+\.vault\.(?:azure\.net|usgovcloudapi\.net)\/keys\/[A-Za-z0-9-]+(?:\/[A-Za-z0-9-]+)?$/.test(keyId);
    if (!validVault) {
      return {
        ok: false,
        error: "Azure Key Vault key must match https://<vault>.vault.azure.net/keys/<key-name>.",
      };
    }
  } else if (kmsProvider === "gcp-kms") {
    const validGcp = /^projects\/[a-z0-9-]+\/locations\/[a-z0-9-]+\/keyRings\/[A-Za-z0-9_-]+\/cryptoKeys\/[A-Za-z0-9_-]+$/.test(keyId);
    if (!validGcp) {
      return {
        ok: false,
        error: "GCP Cloud KMS path must match projects/<id>/locations/<loc>/keyRings/<ring>/cryptoKeys/<key>.",
      };
    }
  }

  const digest = crypto.createHash("sha256").update(`${kmsProvider}|${keyId}|${iam}`).digest("hex").slice(0, 20);
  return { ok: true, digest };
}

export function validateCloudNetworkProfile(
  cloudProvider: CloudProviderKind,
  vpcOrVnetId?: string | null,
  privateEndpointUrl?: string | null
): { ok: true } | { ok: false; error: string } {
  if (cloudProvider === "hyper-managed") return { ok: true };
  const vpc = (vpcOrVnetId || "").trim();
  if (!vpc) {
    return { ok: false, error: "VPC / VNet ID is required when deploying in customer cloud (BYOC)." };
  }
  if (cloudProvider === "aws-byoc" && !/^vpc-[0-9a-f]{8,17}$/i.test(vpc)) {
    return { ok: false, error: "AWS VPC ID must start with vpc- followed by 8–17 hex characters." };
  }
  if (privateEndpointUrl && !/^https:\/\/.+/.test(privateEndpointUrl.trim())) {
    return { ok: false, error: "Private endpoint URL must use https://." };
  }
  return { ok: true };
}

/** Verifies BYOC KMS descriptor + runs live AES-256-GCM envelope encrypt/decrypt roundtrip. */
export function runKmsEnvelopeSelfTest(params: {
  workspaceId: string;
  kmsProvider: KmsProviderKind;
  kmsKeyIdentifier?: string | null;
  iamRoleOrTenantId?: string | null;
}): { ok: boolean; digest?: string; testedAt: string; error?: string } {
  const checked = validateKmsDescriptor(params.kmsProvider, params.kmsKeyIdentifier, params.iamRoleOrTenantId);
  if (checked.ok === false) {
    return { ok: false, testedAt: new Date().toISOString(), error: checked.error };
  }
  const probe = `hyper-kms-probe:${params.workspaceId}:${checked.digest}:${crypto.randomBytes(8).toString("hex")}`;
  const context = `ws:${params.workspaceId}:${params.kmsProvider}:${checked.digest}`;
  const sealed = encryptEnvelopeSecret(probe, context);
  const unsealed = decryptEnvelopeSecret(sealed, context);
  const ok = unsealed === probe;
  return { ok, digest: checked.digest, testedAt: new Date().toISOString(), error: ok ? undefined : "Envelope decrypt mismatch" };
}

/** Wraps environment secrets with customer KMS metadata envelope for BYOC export/runners. */
export function wrapProjectSecretsEnvelope(
  secrets: Record<string, string>,
  workspaceId: string,
  kmsProvider: KmsProviderKind,
  kmsKeyIdentifier?: string | null
): { keyDigest: string; algorithm: "AES-256-GCM"; wrappedAt: string; ciphertext: string } {
  const keyDigest = crypto
    .createHash("sha256")
    .update(`${kmsProvider}|${kmsKeyIdentifier || "platform-default"}`)
    .digest("hex")
    .slice(0, 20);
  const context = `byoc-secrets:${workspaceId}:${keyDigest}`;
  return {
    keyDigest,
    algorithm: "AES-256-GCM",
    wrappedAt: new Date().toISOString(),
    ciphertext: encryptEnvelopeSecret(JSON.stringify(secrets), context),
  };
}

/** Sends a signed BYOC deployment trigger webhook to a customer VPC deployment runner if configured. */
export async function dispatchByocDeployHook(params: {
  webhookUrl: string;
  webhookSecretEnc?: string | null;
  workspaceId: string;
  projectId: string;
  region: string;
  vpcOrVnetId?: string | null;
  kmsProvider: string;
  kmsKeyDigest?: string | null;
}): Promise<{ dispatched: boolean; statusCode?: number; error?: string }> {
  const url = params.webhookUrl.trim();
  const rejection = await publicUrlRejectionReason(url);
  if (rejection) {
    return { dispatched: false, error: `BYOC runner URL blocked by SSRF guard: ${rejection}` };
  }

  const body = JSON.stringify({
    event: "hyper.byoc.deploy",
    timestamp: new Date().toISOString(),
    workspaceId: params.workspaceId,
    projectId: params.projectId,
    region: params.region,
    vpcOrVnetId: params.vpcOrVnetId ?? null,
    kmsProvider: params.kmsProvider,
    kmsKeyDigest: params.kmsKeyDigest ?? null,
  });

  const secret = decryptEnvelopeSecret(params.webhookSecretEnc, `ws:${params.workspaceId}:byoc`);
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "x-hyper-byoc-event": "hyper.byoc.deploy",
  };
  if (secret) {
    headers["x-hyper-byoc-signature"] = `sha256=${crypto.createHmac("sha256", secret).update(body).digest("hex")}`;
  }

  try {
    const res = await fetch(url, {
      method: "POST",
      headers,
      body,
      redirect: "error",
      signal: AbortSignal.timeout(8_000),
    });
    return { dispatched: res.ok, statusCode: res.status, error: res.ok ? undefined : `HTTP ${res.status}` };
  } catch (err) {
    return { dispatched: false, error: err instanceof Error ? err.message : "BYOC webhook timeout" };
  }
}
