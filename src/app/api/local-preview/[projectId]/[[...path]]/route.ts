import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import {
  authFailed,
  enforceProjectScope,
  isRoutableProjectSlug,
  resolveVcaasContext,
} from "@/app/api/vcaas/_shared";
import { serveLocalPreviewResponse } from "@/lib/local-ai/preview-response";

export const dynamic = "force-dynamic";

async function handle(
  req: NextRequest,
  { params }: { params: Promise<{ projectId: string; path?: string[] }> }
) {
  const auth = await resolveVcaasContext(req, { rateScope: "vcaas-read" });
  if (authFailed(auth)) return auth.response;

  const { projectId, path } = await params;
  if (!isRoutableProjectSlug(projectId)) {
    return NextResponse.json({ ok: false, error: "Invalid project" }, { status: 404 });
  }

  const outOfScope = await enforceProjectScope(auth.team, "GET", ["projects", projectId]);
  if (outOfScope) return outOfScope;
  const base = `/api/local-preview/${encodeURIComponent(projectId)}`;
  return serveLocalPreviewResponse({
    projectId,
    scope: "dev",
    pathSegments: path ?? [],
    base,
    withVisualAgent: false,
  });
}

export const GET = handle;
export const HEAD = handle;
