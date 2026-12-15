import { NextRequest, NextResponse } from "next/server";
import { hydrateLocalProjectFromDb } from "@/lib/local-ai/pg-sync";
import { shouldUseLocalEngine } from "@/lib/local-ai/providers";
import { buildSourceArchiveZip } from "@/lib/local-ai/store";
import { publicUrlRejectionReason } from "@/lib/safe-url";
import { vcaasRequest } from "@/lib/vcaas-server";
import { recordAuditLog } from "@/lib/audit";
import { refundCredits, reserveCredits } from "@/lib/credits";
import { authFailed, enforceProjectScope, isRoutableProjectSlug, resolveVcaasContext } from "@/app/api/vcaas/_shared";

// Binary source-code proxy. Fetches the VCaaS source-code signed URL, then
// downloads the ZIP archive SERVER-SIDE (avoids browser CORS on the storage
// host) and streams the raw bytes back to the client with Content-Type
// application/zip plus x-files-count and x-commit-sha metadata headers.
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

  const reservation = await reserveCredits({
    userId: auth.team.userId,
    amount: 1,
    reason: `GET /projects/${projectId}/source-code`,
    vcaasProjectId: projectId,
    ipAddress: auth.team.ipAddress,
  });
  if (reservation.ok === false) {
    return NextResponse.json(
      { ok: false, error: reservation.error, code: reservation.code, balance: reservation.balance },
      { status: reservation.status }
    );
  }

  const runExport = async (): Promise<NextResponse> => {
  try {
    if (shouldUseLocalEngine()) {
      await hydrateLocalProjectFromDb(projectId, "dev");
      const archive = buildSourceArchiveZip(projectId);
      if (!archive) {
        return NextResponse.json({ ok: false, error: "Project not found" }, { status: 404 });
      }
      return new NextResponse(new Uint8Array(archive.buffer), {
        status: 200,
        headers: {
          "Content-Type": "application/zip",
          "Content-Length": String(archive.buffer.byteLength),
          "x-files-count": String(archive.filesCount),
          "x-commit-sha": archive.commitSha,
          "Cache-Control": "no-store",
        },
      });
    }
    // 1) Ask VCaaS for the signed download URL + metadata.
    const metaRes = await vcaasRequest(`/projects/${projectId}/source-code`);
    const metaJson = (await metaRes.json()) as {
      errors: { errorCode: string; errorMessage: string } | null;
      data: { filesCount?: number; lastCommitSha?: string; downloadUrl?: string | null } | null;
    };

    if (metaJson.errors || !metaJson.data?.downloadUrl) {
      const errorMessage =
        metaJson.errors?.errorMessage ||
        "No download URL returned for project source code";
      // Map known VCaaS error codes to sensible HTTP statuses.
      const code = metaJson.errors?.errorCode;
      const status =
        code === "PROJECT_NOT_FOUND"
          ? 404
          : code === "INSUFFICIENT_CREDITS"
          ? 402
          : code === "MISSING_PROJECT_ID"
          ? 400
          : metaRes.ok
          ? 502
          : metaRes.status || 500;
      return NextResponse.json({ ok: false, error: errorMessage }, { status });
    }

    const { downloadUrl, filesCount, lastCommitSha } = metaJson.data;

    // 2) Validate and download the ZIP archive server-side (refuse SSRF/redirects).
    const urlRejection = await publicUrlRejectionReason(downloadUrl);
    if (urlRejection) {
      return NextResponse.json({ ok: false, error: urlRejection }, { status: 400 });
    }
    const zipRes = await fetch(downloadUrl, {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
    });
    if (!zipRes.ok) {
      return NextResponse.json(
        { ok: false, error: `Failed to download source archive (HTTP ${zipRes.status})` },
        { status: 502 }
      );
    }

    const buffer = await zipRes.arrayBuffer();

    // 3) Return raw ZIP bytes with metadata headers.
    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Length": String(buffer.byteLength),
        "x-files-count": String(filesCount ?? 0),
        "x-commit-sha": String(lastCommitSha ?? ""),
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Failed to fetch source code" },
      { status: 500 }
    );
  }
  };

  const res = await runExport();
  if (res.status >= 400) {
    await refundCredits({
      userId: auth.team.userId,
      amount: 1,
      reservationId: reservation.reservationId,
      reason: `Refund failed GET /projects/${projectId}/source-code`,
      vcaasProjectId: projectId,
      ipAddress: auth.team.ipAddress,
      metadata: { httpStatus: res.status },
    }).catch((err) => console.error("[source-code] refund failed:", err));
  } else {
    await recordAuditLog({
      actorUserId: auth.team.userId,
      targetUserId: auth.team.userId,
      action: "vcaas.source_code_export",
      resourceType: "vcaas_project",
      resourceId: projectId,
      ipAddress: auth.team.ipAddress,
    });
  }
  return res;
}
