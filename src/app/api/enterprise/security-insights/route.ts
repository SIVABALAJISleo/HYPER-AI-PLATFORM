import { and, desc, eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { authFailed, isRoutableProjectSlug, resolveVcaasContext } from "@/app/api/vcaas/_shared";
import { getDb } from "@/db";
import { securityMemories, securitySweeps, userProjects, workspaceMembers, workspaces } from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import { refundCredits, reserveCredits } from "@/lib/credits";
import { loadProjectSourceBundle } from "@/lib/project-files-loader";
import { scanProjectSecurity } from "@/lib/security-scanner";
import { canAdminWorkspaceRole, canEditRole, listUserWorkspaces } from "@/lib/workspaces";

export const dynamic = "force-dynamic";

const AI_PENTEST_CREDIT_COST = 5;

const PRIORITY_RANK: Record<string, number> = {
  critical: 0,
  high: 1,
  standard: 2,
  low: 3,
};

export async function GET(req: NextRequest) {
  const auth = await resolveVcaasContext(req, { rateScope: "vcaas-read" });
  if (authFailed(auth)) return auth.response;

  const db = getDb();
  const userWorkspaces = await listUserWorkspaces(auth.team.userId);
  const requestedWs = req.nextUrl.searchParams.get("workspaceId")?.trim();
  const activeWs =
    userWorkspaces.find((w) => w.id === requestedWs) ||
    userWorkspaces.find((w) => w.id === auth.team.activeWorkspaceId) ||
    userWorkspaces[0];

  if (!activeWs) {
    return NextResponse.json({
      ok: true,
      data: {
        workspace: null,
        projects: [],
        memories: [],
        sweeps: [],
      },
    });
  }

  const [wsRow] = await db
    .select({
      id: workspaces.id,
      name: workspaces.name,
      plan: workspaces.plan,
      securityScanSchedule: workspaces.securityScanSchedule,
      lastSecuritySweepAt: workspaces.lastSecuritySweepAt,
      internalPublishOnly: workspaces.internalPublishOnly,
    })
    .from(workspaces)
    .where(eq(workspaces.id, activeWs.id))
    .limit(1);

  const [projectRows, memoryRows, sweepRows] = await Promise.all([
    db
      .select({
        projectId: userProjects.vcaasProjectId,
        title: userProjects.title,
        visibility: userProjects.visibility,
        isPublic: userProjects.isPublic,
        securityReviewPriority: userProjects.securityReviewPriority,
        lastSecurityScore: userProjects.lastSecurityScore,
        lastSecurityScanAt: userProjects.lastSecurityScanAt,
      })
      .from(userProjects)
      .where(eq(userProjects.workspaceId, activeWs.id)),
    db
      .select()
      .from(securityMemories)
      .where(eq(securityMemories.workspaceId, activeWs.id))
      .orderBy(desc(securityMemories.createdAt))
      .limit(100),
    db
      .select({
        id: securitySweeps.id,
        vcaasProjectId: securitySweeps.vcaasProjectId,
        scanType: securitySweeps.scanType,
        status: securitySweeps.status,
        score: securitySweeps.score,
        criticalCount: securitySweeps.criticalCount,
        warningCount: securitySweeps.warningCount,
        piiCount: securitySweeps.piiCount,
        creditsCharged: securitySweeps.creditsCharged,
        summary: securitySweeps.summary,
        findingsJson: securitySweeps.findingsJson,
        createdAt: securitySweeps.createdAt,
      })
      .from(securitySweeps)
      .where(eq(securitySweeps.workspaceId, activeWs.id))
      .orderBy(desc(securitySweeps.createdAt))
      .limit(30),
  ]);

  const sortedProjects = [...projectRows].sort((a, b) => {
    const rankA = PRIORITY_RANK[a.securityReviewPriority] ?? 2;
    const rankB = PRIORITY_RANK[b.securityReviewPriority] ?? 2;
    if (rankA !== rankB) return rankA - rankB;
    return (a.lastSecurityScore ?? 100) - (b.lastSecurityScore ?? 100);
  });

  return NextResponse.json({
    ok: true,
    data: {
      workspace: wsRow ? { ...wsRow, role: activeWs.role } : null,
      projects: sortedProjects,
      memories: memoryRows,
      sweeps: sweepRows.map((s) => ({
        ...s,
        creditsCharged: Number(s.creditsCharged || 0),
        createdAt: s.createdAt.toISOString(),
      })),
    },
  });
}

export async function POST(req: NextRequest) {
  const auth = await resolveVcaasContext(req, { rateScope: "vcaas-write" });
  if (authFailed(auth)) return auth.response;

  const body = (await req.json().catch(() => null)) as {
    action?: "updatePolicy" | "updatePriority" | "addMemory" | "deleteMemory" | "runSweep" | "runPentest";
    workspaceId?: string;
    projectId?: string;
    securityScanSchedule?: "manual" | "weekly" | "monthly";
    priority?: "low" | "standard" | "high" | "critical";
    rule?: string;
    filePattern?: string;
    status?: "accepted-risk" | "remediated" | "policy-note";
    note?: string;
    memoryId?: string;
    includePii?: boolean;
  } | null;

  const workspaceId = body?.workspaceId?.trim() || auth.team.activeWorkspaceId || "";
  if (!workspaceId) {
    return NextResponse.json({ ok: false, error: "Workspace ID is required." }, { status: 400 });
  }

  const db = getDb();
  const [member] = await db
    .select({ role: workspaceMembers.role })
    .from(workspaceMembers)
    .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, auth.team.userId)))
    .limit(1);

  if (!member || !canEditRole(member.role)) {
    return NextResponse.json({ ok: false, error: "Editor or Admin workspace membership required." }, { status: 403 });
  }

  if (body?.action === "updatePolicy") {
    if (!canAdminWorkspaceRole(member.role)) {
      return NextResponse.json({ ok: false, error: "Only workspace owners/admins can update org scan schedules." }, { status: 403 });
    }
    const schedule = body.securityScanSchedule;
    if (schedule !== "manual" && schedule !== "weekly" && schedule !== "monthly") {
      return NextResponse.json({ ok: false, error: "Invalid scan schedule." }, { status: 400 });
    }
    await db
      .update(workspaces)
      .set({ securityScanSchedule: schedule, updatedAt: new Date() })
      .where(eq(workspaces.id, workspaceId));

    await recordAuditLog({
      actorUserId: auth.team.userId,
      targetUserId: auth.team.userId,
      action: "enterprise.security_schedule",
      resourceType: "workspace",
      resourceId: workspaceId,
      ipAddress: auth.team.ipAddress,
      details: { schedule },
    });

    return NextResponse.json({ ok: true, data: { securityScanSchedule: schedule } });
  }

  if (body?.action === "updatePriority") {
    const projectId = body.projectId?.trim() || "";
    const priority = body.priority;
    if (!isRoutableProjectSlug(projectId) || !priority || !(priority in PRIORITY_RANK)) {
      return NextResponse.json({ ok: false, error: "Valid projectId and priority are required." }, { status: 400 });
    }
    await db
      .update(userProjects)
      .set({ securityReviewPriority: priority })
      .where(and(eq(userProjects.workspaceId, workspaceId), eq(userProjects.vcaasProjectId, projectId)));
    return NextResponse.json({ ok: true, data: { projectId, priority } });
  }

  if (body?.action === "addMemory") {
    const rule = body.rule?.trim() || "*";
    const filePattern = body.filePattern?.trim() || "*";
    const status =
      body.status === "remediated" || body.status === "policy-note" ? body.status : "accepted-risk";
    const note = body.note?.trim().slice(0, 300) || "";
    const projId = body.projectId?.trim() || null;

    if (!note) {
      return NextResponse.json({ ok: false, error: "Security memory note is required." }, { status: 400 });
    }

    const [created] = await db
      .insert(securityMemories)
      .values({
        workspaceId,
        vcaasProjectId: projId,
        rule,
        filePattern,
        status,
        note,
        createdByUserId: auth.team.userId,
      })
      .returning();

    return NextResponse.json({ ok: true, data: created });
  }

  if (body?.action === "deleteMemory") {
    const memoryId = body.memoryId?.trim() || "";
    if (!memoryId) {
      return NextResponse.json({ ok: false, error: "memoryId is required." }, { status: 400 });
    }
    await db
      .delete(securityMemories)
      .where(and(eq(securityMemories.id, memoryId), eq(securityMemories.workspaceId, workspaceId)));
    return NextResponse.json({ ok: true });
  }

  const memories = await db
    .select()
    .from(securityMemories)
    .where(eq(securityMemories.workspaceId, workspaceId));

  if (body?.action === "runSweep") {
    const projRows = await db
      .select({ vcaasProjectId: userProjects.vcaasProjectId })
      .from(userProjects)
      .where(eq(userProjects.workspaceId, workspaceId))
      .limit(12);

    const includePii = body.includePii !== false;
    const sweepResults = [];

    for (const row of projRows) {
      const bundle = await loadProjectSourceBundle(row.vcaasProjectId, auth.ctx.accountUserId).catch(() => null);
      if (!bundle || !bundle.found) continue;

      const projMemories = memories.filter(
        (m) => !m.vcaasProjectId || m.vcaasProjectId === row.vcaasProjectId
      );
      const report = scanProjectSecurity(row.vcaasProjectId, bundle.files, bundle.secretNames, {
        includePii,
        deepPentest: true,
        memories: projMemories,
      });

      await db
        .update(userProjects)
        .set({
          lastSecurityScore: report.score,
          lastSecurityScanAt: new Date(),
          securityReviewPriority: report.reviewPriority,
        })
        .where(eq(userProjects.vcaasProjectId, row.vcaasProjectId));

      const [sweep] = await db
        .insert(securitySweeps)
        .values({
          workspaceId,
          vcaasProjectId: row.vcaasProjectId,
          scanType: includePii ? "pii-audit" : "scheduled-deep",
          status: "completed",
          score: report.score,
          criticalCount: report.criticalCount,
          warningCount: report.warningCount,
          piiCount: report.piiCount,
          creditsCharged: "0.00",
          findingsJson: report.findings.slice(0, 25) as unknown as Record<string, unknown>[],
          summary: `Scanned ${report.scannedFiles} files (${report.criticalCount} critical, ${report.piiCount} PII alerts, ${report.suppressedCount} suppressed by Security Memory).`,
          triggeredByUserId: auth.team.userId,
        })
        .returning();

      sweepResults.push(sweep);
    }

    await db
      .update(workspaces)
      .set({ lastSecuritySweepAt: new Date(), updatedAt: new Date() })
      .where(eq(workspaces.id, workspaceId));

    return NextResponse.json({ ok: true, data: { scannedProjects: sweepResults.length, sweeps: sweepResults } });
  }

  if (body?.action === "runPentest") {
    const projectId = body.projectId?.trim() || "";
    if (!isRoutableProjectSlug(projectId)) {
      return NextResponse.json({ ok: false, error: "Valid projectId is required for AI penetration testing." }, { status: 400 });
    }

    const reservation = await reserveCredits({
      userId: auth.team.userId,
      amount: AI_PENTEST_CREDIT_COST,
      reason: `Paid AI Penetration Test (${projectId})`,
      vcaasProjectId: projectId,
      ipAddress: auth.team.ipAddress,
    });
    if (reservation.ok === false) {
      return NextResponse.json(
        { ok: false, error: reservation.error, code: reservation.code, balance: reservation.balance },
        { status: reservation.status }
      );
    }

    try {
      const bundle = await loadProjectSourceBundle(projectId, auth.ctx.accountUserId);
      if (!bundle.found) {
        throw new Error("Project source files could not be loaded.");
      }

      const projMemories = memories.filter((m) => !m.vcaasProjectId || m.vcaasProjectId === projectId);
      const report = scanProjectSecurity(projectId, bundle.files, bundle.secretNames, {
        includePii: true,
        deepPentest: true,
        memories: projMemories,
      });

      await db
        .update(userProjects)
        .set({
          lastSecurityScore: report.score,
          lastSecurityScanAt: new Date(),
          securityReviewPriority: report.reviewPriority,
        })
        .where(eq(userProjects.vcaasProjectId, projectId));

      const [sweep] = await db
        .insert(securitySweeps)
        .values({
          workspaceId,
          vcaasProjectId: projectId,
          scanType: "ai-pentest",
          status: "completed",
          score: report.score,
          criticalCount: report.criticalCount,
          warningCount: report.warningCount,
          piiCount: report.piiCount,
          creditsCharged: AI_PENTEST_CREDIT_COST.toFixed(2),
          findingsJson: report.findings.slice(0, 40) as unknown as Record<string, unknown>[],
          summary: `Paid AI Penetration Test completed across ${report.scannedFiles} files — ${report.criticalCount} critical, ${report.warningCount} warnings, ${report.piiCount} PII findings.`,
          triggeredByUserId: auth.team.userId,
        })
        .returning();

      await recordAuditLog({
        actorUserId: auth.team.userId,
        targetUserId: auth.team.userId,
        action: "enterprise.ai_pentest",
        resourceType: "vcaas_project",
        resourceId: projectId,
        ipAddress: auth.team.ipAddress,
        details: { score: report.score, criticalCount: report.criticalCount, creditsCharged: AI_PENTEST_CREDIT_COST },
      });

      return NextResponse.json({
        ok: true,
        data: {
          sweep,
          report,
          balanceAfter: reservation.balanceAfter,
        },
      });
    } catch (error) {
      await refundCredits({
        userId: auth.team.userId,
        amount: AI_PENTEST_CREDIT_COST,
        reservationId: reservation.reservationId,
        reason: "Refund failed AI penetration test",
        vcaasProjectId: projectId,
        ipAddress: auth.team.ipAddress,
      }).catch(() => {});

      return NextResponse.json(
        { ok: false, error: error instanceof Error ? error.message : "AI penetration test failed." },
        { status: 500 }
      );
    }
  }

  return NextResponse.json({ ok: false, error: "Unsupported security governance action." }, { status: 400 });
}
