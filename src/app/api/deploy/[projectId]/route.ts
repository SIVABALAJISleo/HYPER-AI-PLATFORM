import { NextRequest, NextResponse } from "next/server";
import { deployToCloudflarePages } from "@/lib/deploy/cloudflare-pages";
import { provisionNeonDatabase } from "@/lib/deploy/neon-provisioner";
import { getR2Status } from "@/lib/deploy/r2-storage";
import { deployToWorkersForPlatforms } from "@/lib/deploy/workers-for-platforms";
import { dispatchToMicroVm } from "@/lib/deploy/microvm-fallback";
import { resolveRuntimeMode } from "@/lib/runtime-mode";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ projectId: string }> }
) {
  const { projectId } = await context.params;
  const body = (await req.json().catch(() => ({}))) as {
    assets?: Record<string, string>;
    accountId?: string;
    apiToken?: string;
    neonApiKey?: string;
  };

  const deployResult = await deployToCloudflarePages(
    {
      projectName: projectId,
      accountId: body.accountId,
      apiToken: body.apiToken,
    },
    body.assets || {}
  );

  const neonStatus = body.neonApiKey
    ? await provisionNeonDatabase(projectId, body.neonApiKey)
    : { ok: false, status: "unconfigured" as const };

  const mode = resolveRuntimeMode();
  const wfp = mode.managedHosting
    ? await deployToWorkersForPlatforms(projectId, "")
    : { ok: false, status: "unconfigured" as const };
  const microVm = mode.microVmFallback
    ? await dispatchToMicroVm(projectId)
    : { ok: false, status: "unconfigured" as const };

  return NextResponse.json({
    ok: deployResult.ok || wfp.ok,
    runtimeMode: mode,
    deploy: deployResult,
    workersForPlatforms: wfp,
    microVm,
    neon: neonStatus,
    r2: getR2Status(),
  });
}
