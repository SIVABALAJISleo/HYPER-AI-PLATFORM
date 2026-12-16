import { NextRequest, NextResponse } from "next/server";
import { deployToCloudflarePages } from "@/lib/deploy/cloudflare-pages";
import { provisionNeonDatabase } from "@/lib/deploy/neon-provisioner";
import { getR2Status } from "@/lib/deploy/r2-storage";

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

  return NextResponse.json({
    ok: deployResult.ok,
    deploy: deployResult,
    neon: neonStatus,
    r2: getR2Status(),
  });
}
