import crypto from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import {
  authFailed,
  recordOwnedProject,
  resolveVcaasContext,
} from "@/app/api/vcaas/_shared";
import { getDb } from "@/db";
import { userProjects } from "@/db/schema";
import { refundCredits, reserveCredits } from "@/lib/credits";
import { HYPER_TEMPLATES } from "@/lib/hyper-templates";
import { startLocalAgentRun } from "@/lib/local-ai/engine";
import { hydrateLocalProjectFromDb, syncLocalProjectToDb } from "@/lib/local-ai/pg-sync";
import { shouldUseLocalEngine } from "@/lib/local-ai/providers";
import {
  applyGeneratedChanges,
  createLocalProject,
  readAllProjectFiles,
  readProjectMeta,
  snapshotProjectVersion,
} from "@/lib/local-ai/store";
import { slugify } from "@/lib/project-slug";
import { getProjectAccess } from "@/lib/workspaces";
import { vcaasRequest } from "@/lib/vcaas-server";

export const dynamic = "force-dynamic";

function uniqueRemixSlug(baseName: string): string {
  const clean = slugify(baseName).slice(0, 24) || "remix-app";
  const suffix = crypto.randomBytes(2).toString("hex");
  return `${clean}-${suffix}`.slice(0, 35);
}

export async function POST(req: NextRequest) {
  const auth = await resolveVcaasContext(req, { rateScope: "vcaas-write" });
  if (authFailed(auth)) return auth.response;

  const body = (await req.json().catch(() => null)) as {
    sourceProjectId?: string;
    templateId?: string;
    name?: string;
  } | null;

  const sourceProjectId = body?.sourceProjectId?.trim();
  const templateId = body?.templateId?.trim();

  if (!sourceProjectId && !templateId) {
    return NextResponse.json(
      { ok: false, error: "Provide either sourceProjectId or templateId to remix." },
      { status: 400 }
    );
  }

  const db = getDb();

  // ── Path A: Remix an existing public/owned community project ──────────────
  if (sourceProjectId) {
    const [srcRow] = await db
      .select()
      .from(userProjects)
      .where(eq(userProjects.vcaasProjectId, sourceProjectId))
      .limit(1);

    const access = await getProjectAccess(auth.team.userId, sourceProjectId);
    if (!srcRow || (!srcRow.isPublic && !access.allowed)) {
      return NextResponse.json(
        { ok: false, error: "This project is not available for remixing." },
        { status: 404 }
      );
    }

    const reservation = await reserveCredits({
      userId: auth.team.userId,
      amount: 2,
      reason: `POST /api/showcase/remix (${sourceProjectId})`,
      vcaasProjectId: sourceProjectId,
      ipAddress: auth.team.ipAddress,
    });
    if (reservation.ok === false) {
      return NextResponse.json(
        { ok: false, error: reservation.error, code: reservation.code },
        { status: reservation.status }
      );
    }

    const requestedSlug = uniqueRemixSlug(body?.name || `${sourceProjectId}-remix`);
    const label = srcRow.title ? `${srcRow.title} (Remix)` : `${sourceProjectId} Remix`;

    const safeRefundA = async (reason: string) => {
      await refundCredits({
        userId: auth.team.userId,
        amount: 2,
        reservationId: reservation.reservationId,
        reason,
        vcaasProjectId: sourceProjectId,
        ipAddress: auth.team.ipAddress,
      }).catch(() => {});
    };

    try {
      if (shouldUseLocalEngine()) {
        await hydrateLocalProjectFromDb(sourceProjectId, "dev");
        const srcMeta = readProjectMeta(sourceProjectId);
        const srcFiles = readAllProjectFiles(sourceProjectId);
        const fileEntries = Object.entries(srcFiles);

        const { meta } = createLocalProject({
          projectId: requestedSlug,
          label,
          description: srcRow.description || srcMeta?.description || `Remixed from ${sourceProjectId}`,
        });

        if (fileEntries.length > 0) {
          applyGeneratedChanges(
            meta.projectId,
            fileEntries.map(([path, content]) => ({ path, content })),
            []
          );
          snapshotProjectVersion(meta.projectId, {
            name: `Remixed from ${sourceProjectId}`,
            prompt: `Remixed from ${sourceProjectId}`,
            commitMessage: `Initial remix of ${fileEntries.length} files`,
          });
          await syncLocalProjectToDb(meta.projectId, "dev");
        }

        await recordOwnedProject(auth.team.userId, meta.projectId, auth.team.ipAddress, "project.remix", {
          workspaceId: auth.team.activeWorkspaceId,
          title: label,
          description: meta.description,
          category: srcRow.category || "SaaS & Dashboards",
        });

        await db
          .update(userProjects)
          .set({ remixCount: sql`${userProjects.remixCount} + 1` })
          .where(and(eq(userProjects.vcaasProjectId, sourceProjectId)));

        return NextResponse.json({
          ok: true,
          data: { projectId: meta.projectId, label: meta.label },
        });
      }

      // Cloud VCaaS transfer flow (export -> create -> import)
      const expRes = await vcaasRequest(`/projects/${encodeURIComponent(sourceProjectId)}/export`, {
        method: "POST",
        body: JSON.stringify({ includeRecords: false }),
      });
      const expJson = (await expRes.json().catch(() => null)) as {
        data?: { importCode?: string };
        errors?: { errorMessage?: string };
      } | null;
      if (!expRes.ok || !expJson?.data?.importCode) {
        await safeRefundA("Refund failed project export during remix");
        return NextResponse.json(
          { ok: false, error: expJson?.errors?.errorMessage || "Could not export source project for remix." },
          { status: 502 }
        );
      }

      const createRes = await vcaasRequest("/projects", {
        method: "POST",
        body: JSON.stringify({ projectId: requestedSlug, label, description: srcRow.description || "" }),
      });
      const createJson = (await createRes.json().catch(() => null)) as {
        data?: { projectId?: string };
        errors?: { errorMessage?: string };
      } | null;
      const newId = createJson?.data?.projectId;
      if (!createRes.ok || !newId) {
        await safeRefundA("Refund failed remix project creation");
        return NextResponse.json(
          { ok: false, error: createJson?.errors?.errorMessage || "Could not create remix project." },
          { status: 502 }
        );
      }

      const importRes = await vcaasRequest(`/projects/${encodeURIComponent(newId)}/import`, {
        method: "POST",
        body: JSON.stringify({ importCode: expJson.data.importCode }),
      });
      const importJson = (await importRes.json().catch(() => null)) as {
        errors?: { errorMessage?: string };
      } | null;
      if (!importRes.ok || importJson?.errors) {
        await safeRefundA("Refund failed remix import");
        return NextResponse.json(
          { ok: false, error: importJson?.errors?.errorMessage || "Could not import files into remix project." },
          { status: 502 }
        );
      }

      await recordOwnedProject(auth.team.userId, newId, auth.team.ipAddress, "project.remix", {
        workspaceId: auth.team.activeWorkspaceId,
        title: label,
        description: srcRow.description || undefined,
        category: srcRow.category || undefined,
      });

      await db
        .update(userProjects)
        .set({ remixCount: sql`${userProjects.remixCount} + 1` })
        .where(eq(userProjects.vcaasProjectId, sourceProjectId));

      return NextResponse.json({ ok: true, data: { projectId: newId, label } });
    } catch (error) {
      await safeRefundA("Refund exception during project remix");
      return NextResponse.json(
        { ok: false, error: error instanceof Error ? error.message : "Failed to remix project." },
        { status: 500 }
      );
    }
  }

  // ── Path B: Remix one of the 102+ HYPER Templates ─────────────────────────
  const template = HYPER_TEMPLATES.find((t) => t.id === templateId);
  if (!template) {
    return NextResponse.json({ ok: false, error: "Template not found." }, { status: 404 });
  }

  const reservation = await reserveCredits({
    userId: auth.team.userId,
    amount: 3,
    reason: `POST /api/showcase/remix (template:${template.id})`,
    ipAddress: auth.team.ipAddress,
  });
  if (reservation.ok === false) {
    return NextResponse.json(
      { ok: false, error: reservation.error, code: reservation.code },
      { status: reservation.status }
    );
  }

  const requestedSlug = uniqueRemixSlug(body?.name || template.title);

  const safeRefundB = async (reason: string) => {
    await refundCredits({
      userId: auth.team.userId,
      amount: 3,
      reservationId: reservation.reservationId,
      reason,
      ipAddress: auth.team.ipAddress,
    }).catch(() => {});
  };

  try {
    if (shouldUseLocalEngine()) {
      const { meta } = createLocalProject({
        projectId: requestedSlug,
        label: template.title,
        description: template.subtitle,
      });

      const runRes = await startLocalAgentRun({
        projectId: meta.projectId,
        prompt: template.prompt,
        mode: "build",
      });

      if ("errorCode" in runRes) {
        await safeRefundB(`Refund failed template remix (${runRes.errorCode})`);
        return NextResponse.json({ ok: false, error: runRes.errorMessage }, { status: runRes.status });
      }

      await recordOwnedProject(auth.team.userId, meta.projectId, auth.team.ipAddress, "project.remix_template", {
        workspaceId: auth.team.activeWorkspaceId,
        title: template.title,
        description: template.subtitle,
        category: template.category,
      });

      return NextResponse.json({
        ok: true,
        data: { projectId: meta.projectId, label: template.title, startedBuild: true },
      });
    }

    const launchRes = await vcaasRequest("/projects/launch", {
      method: "POST",
      body: JSON.stringify({
        projectId: requestedSlug,
        label: template.title,
        description: template.subtitle,
        prompt: template.prompt,
      }),
    });
    const launchJson = (await launchRes.json().catch(() => null)) as {
      data?: { projectId?: string };
      errors?: { errorMessage?: string };
    } | null;

    const launchedId = launchJson?.data?.projectId;
    if (!launchRes.ok || !launchedId) {
      await safeRefundB("Refund failed cloud template remix launch");
      return NextResponse.json(
        { ok: false, error: launchJson?.errors?.errorMessage || "Failed to launch remixed template." },
        { status: 502 }
      );
    }

    await recordOwnedProject(auth.team.userId, launchedId, auth.team.ipAddress, "project.remix_template", {
      workspaceId: auth.team.activeWorkspaceId,
      title: template.title,
      description: template.subtitle,
      category: template.category,
    });

    return NextResponse.json({
      ok: true,
      data: { projectId: launchedId, label: template.title, startedBuild: true },
    });
  } catch (error) {
    await safeRefundB("Refund exception during template remix");
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Failed to launch remixed template." },
      { status: 500 }
    );
  }
}
