import { strFromU8, unzipSync } from "fflate";
import { hydrateLocalProjectFromDb } from "@/lib/local-ai/pg-sync";
import { shouldUseLocalEngine } from "@/lib/local-ai/providers";
import { readAllProjectFiles, readProjectMeta } from "@/lib/local-ai/store";
import { publicUrlRejectionReason } from "@/lib/safe-url";
import { vcaasRequest } from "@/lib/vcaas-server";
import type { VcaasProject } from "@/lib/vcaas-types";

const TEXT_FILE_EXT = /\.(?:ts|tsx|js|jsx|mjs|cjs|html|htm|css|json|md|sql|env|txt)$/i;

export async function loadProjectSourceBundle(
  projectId: string,
  accountUserId?: string
): Promise<{ found: boolean; files: Record<string, string>; secretNames: string[] }> {
  if (shouldUseLocalEngine()) {
    await hydrateLocalProjectFromDb(projectId, "dev");
    const meta = readProjectMeta(projectId);
    if (!meta) {
      return { found: false, files: {}, secretNames: [] };
    }
    return {
      found: true,
      files: readAllProjectFiles(projectId),
      secretNames: (meta.secrets || []).map((s) => s.secretName),
    };
  }

  const [projRes, srcRes] = await Promise.all([
    vcaasRequest(`/projects/${encodeURIComponent(projectId)}`, {}, { accountUserId }),
    vcaasRequest(`/projects/${encodeURIComponent(projectId)}/source-code`, {}, { accountUserId }),
  ]);

  if (!projRes.ok && projRes.status === 404) {
    return { found: false, files: {}, secretNames: [] };
  }

  const projJson = (await projRes.json().catch(() => null)) as { data?: VcaasProject } | null;
  const secretNames = projJson?.data?.secrets ? projJson.data.secrets.map((s) => s.secretName) : [];

  const srcJson = (await srcRes.json().catch(() => null)) as {
    data?: { downloadUrl?: string | null };
  } | null;

  const files: Record<string, string> = {};
  if (srcJson?.data?.downloadUrl) {
    const rejection = await publicUrlRejectionReason(srcJson.data.downloadUrl);
    if (!rejection) {
      const zipRes = await fetch(srcJson.data.downloadUrl, {
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(25_000),
      });
      if (zipRes.ok) {
        const bytes = new Uint8Array(await zipRes.arrayBuffer());
        const entries = unzipSync(bytes);
        for (const [entryPath, data] of Object.entries(entries)) {
          if (!TEXT_FILE_EXT.test(entryPath) || data.byteLength > 250_000) continue;
          files[entryPath] = strFromU8(data);
        }
      }
    }
  }

  return { found: true, files, secretNames };
}
