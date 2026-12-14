import { NextRequest, NextResponse } from "next/server";
import { strFromU8, unzipSync } from "fflate";
import { authFailed, enforceProjectScope, isRoutableProjectSlug, resolveVcaasContext } from "@/app/api/vcaas/_shared";
import { hydrateLocalProjectFromDb } from "@/lib/local-ai/pg-sync";
import { shouldUseLocalEngine } from "@/lib/local-ai/providers";
import { readAllProjectFiles, readProjectMeta } from "@/lib/local-ai/store";
import { publicUrlRejectionReason } from "@/lib/safe-url";
import { scanProjectSecurity } from "@/lib/security-scanner";
import { vcaasRequest } from "@/lib/vcaas-server";
import type { VcaasProject } from "@/lib/vcaas-types";

export const dynamic = "force-dynamic";

const TEXT_FILE_EXT = /\.(?:ts|tsx|js|jsx|mjs|cjs|html|htm|css|json|md|sql|env|txt)$/i;

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ projectId: string }> }
) {
  const { projectId } = await params;

  const auth = await resolveVcaasContext(req, { rateScope: "vcaas-read" });
  if (authFailed(auth)) return auth.response;

  if (!isRoutableProjectSlug(projectId)) {
    return NextResponse.json({ ok: false, error: "Invalid project", code: "PROJECT_NOT_FOUND" }, { status: 404 });
  }

  const outOfScope = await enforceProjectScope(auth.team, "GET", ["projects", projectId]);
  if (outOfScope) return outOfScope;

  try {
    let files: Record<string, string> = {};
    let secretNames: string[] = [];

    if (shouldUseLocalEngine()) {
      await hydrateLocalProjectFromDb(projectId, "dev");
      const meta = readProjectMeta(projectId);
      if (!meta) {
        return NextResponse.json({ ok: false, error: "Project not found" }, { status: 404 });
      }
      files = readAllProjectFiles(projectId);
      secretNames = (meta.secrets || []).map((s) => s.secretName);
    } else {
      const [projRes, srcRes] = await Promise.all([
        vcaasRequest(`/projects/${encodeURIComponent(projectId)}`, {}, { accountUserId: auth.ctx.accountUserId }),
        vcaasRequest(`/projects/${encodeURIComponent(projectId)}/source-code`, {}, { accountUserId: auth.ctx.accountUserId }),
      ]);

      const projJson = (await projRes.json().catch(() => null)) as { data?: VcaasProject } | null;
      if (projJson?.data?.secrets) {
        secretNames = projJson.data.secrets.map((s) => s.secretName);
      }

      const srcJson = (await srcRes.json().catch(() => null)) as {
        data?: { downloadUrl?: string | null };
      } | null;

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
    }

    const report = scanProjectSecurity(projectId, files, secretNames);
    return NextResponse.json({ ok: true, data: report });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Security scan failed" },
      { status: 500 }
    );
  }
}
