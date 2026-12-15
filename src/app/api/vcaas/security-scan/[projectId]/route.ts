import { and, eq, isNull, or } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { authFailed, enforceProjectScope, isRoutableProjectSlug, resolveVcaasContext } from "@/app/api/vcaas/_shared";
import { getDb } from "@/db";
import { securityMemories, userProjects } from "@/db/schema";
import { loadProjectSourceBundle } from "@/lib/project-files-loader";
import { scanProjectSecurity } from "@/lib/security-scanner";

export const dynamic = "force-dynamic";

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
    const includePii = req.nextUrl.searchParams.get("pii") === "1";
    const deepPentest = req.nextUrl.searchParams.get("pentest") === "1";
    const bundle = await loadProjectSourceBundle(projectId, auth.ctx.accountUserId);
    if (!bundle.found) {
      return NextResponse.json({ ok: false, error: "Project not found" }, { status: 404 });
    }

    const db = getDb();
    const [projRow] = await db
      .select({ workspaceId: userProjects.workspaceId })
      .from(userProjects)
      .where(eq(userProjects.vcaasProjectId, projectId))
      .limit(1);

    const memories = projRow?.workspaceId
      ? await db
          .select({
            id: securityMemories.id,
            rule: securityMemories.rule,
            filePattern: securityMemories.filePattern,
            status: securityMemories.status,
            note: securityMemories.note,
          })
          .from(securityMemories)
          .where(
            and(
              eq(securityMemories.workspaceId, projRow.workspaceId),
              or(isNull(securityMemories.vcaasProjectId), eq(securityMemories.vcaasProjectId, projectId))
            )
          )
      : [];

    const report = scanProjectSecurity(projectId, bundle.files, bundle.secretNames, {
      includePii,
      deepPentest,
      memories,
    });

    await db
      .update(userProjects)
      .set({
        lastSecurityScore: report.score,
        lastSecurityScanAt: new Date(),
        securityReviewPriority: report.reviewPriority,
      })
      .where(eq(userProjects.vcaasProjectId, projectId))
      .catch(() => {});

    return NextResponse.json({ ok: true, data: report });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Security scan failed" },
      { status: 500 }
    );
  }
}
