/**
 * Catch-all proxy: `/api/vcaas/<path>` → `https://builder-api.totalum.app/api/v1/vcaas/<path>` (or `TOTALUM_API_URL`)
 * with the operator's `api-key` header added server-side, after enforcing Better Auth session,
 * email verification, Upstash rate limiting, per-user project ownership, and atomic credit reservation.
 *
 * 📖 What each forwarded path accepts and returns: https://www.totalum.app/totalum-api.md
 */
import { metric } from "@vercel/functions";
import { NextRequest, NextResponse } from "next/server";
import {
  authFailed,
  deleteOwnedProject,
  enforceProjectScope,
  listOwnedProjectIds,
  recordOwnedProject,
  resolveVcaasContext,
} from "@/app/api/vcaas/_shared";
import { recordAuditLog } from "@/lib/audit";
import { isBotBlocked, verifyHumanBotId } from "@/lib/bot-protection";
import { refundCredits, reserveCredits, resolveVcaasCreditCost } from "@/lib/credits";
import { dispatchByocDeployHook } from "@/lib/enterprise-kms";
import { shouldUseLocalEngine } from "@/lib/local-ai/providers";
import { evaluatePublishGovernance, type PublishGovernanceResult } from "@/lib/organizations";
import { normalizeVcaasError, toErrorEnvelope } from "@/lib/vcaas-errors";
import { getVcaasApiKey, vcaasRequest, VcaasPathError } from "@/lib/vcaas-server";

interface VcaasApiResponse {
  errors:
    | {
        errorCode: string;
        errorMessage: string;
        errorDetails?: { reason?: string; httpStatus?: number };
      }
    | null;
  data: unknown;
}

async function handleRequest(
  req: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const startedAt = performance.now();
  const isRead = req.method === "GET" || req.method === "HEAD";

  if (!isRead) {
    const botCheck = await verifyHumanBotId();
    if (isBotBlocked(botCheck)) {
      metric("hyper.vcaas.request", 1, { method: req.method, outcome: "bot_blocked" });
      return botCheck.response;
    }
  }

  const auth = await resolveVcaasContext(req, {
    rateScope: isRead ? "vcaas-read" : "vcaas-write",
  });
  if (authFailed(auth)) {
    metric("hyper.vcaas.request", 1, {
      method: req.method,
      outcome: auth.response.status === 429 ? "rate_limited" : "unauthorized",
    });
    return auth.response;
  }

  const { path } = await params;
  const scopeError = await enforceProjectScope(auth.team, req.method, path);
  if (scopeError) return scopeError;

  const vcaasPath = "/" + path.join("/");
  const targetProjectId =
    path[0] === "projects" && path[1] && path[1] !== "launch" && path[1] !== "credit-limits"
      ? decodeURIComponent(path[1])
      : null;

  let body: string | undefined;
  let parsedBody: Record<string, unknown> | null = null;
  if (req.method !== "GET" && req.method !== "HEAD") {
    try {
      const text = await req.text();
      if (text) {
        body = text;
        parsedBody = JSON.parse(text) as Record<string, unknown>;
      }
    } catch {
      // Non-JSON or empty body
    }
  }

  const subPath = targetProjectId ? path.slice(2).join("/") : "";
  let byocGov: PublishGovernanceResult | null = null;
  if (req.method === "POST" && targetProjectId && subPath === "deployments/deploy") {
    byocGov = await evaluatePublishGovernance({
      projectId: targetProjectId,
      userId: auth.team.userId,
      requestType: "byoc-deploy",
      accountUserId: auth.ctx.accountUserId,
      ipAddress: auth.team.ipAddress,
    });
    if (!byocGov.allowed) {
      return NextResponse.json(
        {
          ok: false,
          error: byocGov.reason || "Customer Cloud (BYOC) deployment blocked pending Organization Action Center approval.",
          code: "POLICY_APPROVAL_REQUIRED",
          data: { approvalRequestId: byocGov.approvalRequestId ?? null },
        },
        { status: 409 }
      );
    }
  }

  const creditCost = resolveVcaasCreditCost(req.method, path, parsedBody);
  let reservationId: string | null = null;

  if (creditCost > 0) {
    const reservation = await reserveCredits({
      userId: auth.team.userId,
      amount: creditCost,
      reason: `${req.method} ${vcaasPath}`,
      vcaasProjectId: targetProjectId,
      ipAddress: auth.team.ipAddress,
    });
    if (reservation.ok === false) {
      return NextResponse.json(
        { ok: false, error: reservation.error, code: reservation.code, data: null },
        { status: reservation.status }
      );
    }
    reservationId = reservation.reservationId;
  }

  const refundReservationIfAny = async (reason: string) => {
    if (!reservationId || creditCost <= 0) return;
    const idToRefund = reservationId;
    reservationId = null;
    await refundCredits({
      userId: auth.team.userId,
      amount: creditCost,
      reservationId: idToRefund,
      reason,
      vcaasProjectId: targetProjectId,
      ipAddress: auth.team.ipAddress,
    }).catch((err) => console.error("[credits] Refund failed:", err));
  };

  try {
    const url = new URL(req.url);
    const queryString = url.searchParams.toString();
    const fullPath = queryString ? `${vcaasPath}?${queryString}` : vcaasPath;

    if (!shouldUseLocalEngine() && parsedBody && req.method === "POST" && path[0] === "projects" && path.slice(2).join("/") === "agent/start") {
      const mode = parsedBody.mode;
      if (mode === "chat" || mode === "plan") {
        const clone = { ...parsedBody };
        delete clone.mode;
        const originalPrompt = typeof clone.prompt === "string" ? clone.prompt : "";
        clone.prompt =
          mode === "chat"
            ? `[READ-ONLY CHAT MODE — DO NOT modify, create, or delete any files. Answer strictly from the existing codebase context:]\n\n${originalPrompt}`
            : `[ARCHITECTURAL PLAN MODE — DO NOT modify or write code files yet. Reply with a structured Markdown specification listing Overview, Files to Touch, Schema Changes, UI Routes, and Step-by-step Build Plan:]\n\n${originalPrompt}`;
        body = JSON.stringify(clone);
      }
    }

    const response = await vcaasRequest(
      fullPath,
      { method: req.method, body },
      { accountUserId: auth.ctx.accountUserId, origin: url.origin }
    );

    const raw = await response.text();
    let json: Partial<VcaasApiResponse> & { error?: unknown; message?: unknown } = {};
    try {
      json = JSON.parse(raw) as typeof json;
    } catch {
      if (response.ok) {
        await refundReservationIfAny("Non-JSON upstream response");
        throw new Error(`upstream answered ${response.status} with a non-JSON body`);
      }
    }

    if (!response.ok && !json.errors) {
      await refundReservationIfAny(`Upstream HTTP ${response.status}`);
      const keyRefused = response.status === 401 || response.status === 403;
      const upstreamMessage =
        typeof json.error === "string" ? json.error : typeof json.message === "string" ? json.message : "";
      const message = keyRefused
        ? getVcaasApiKey()
          ? "Configured backend API key is invalid or revoked — check your server environment variables and restart the app."
          : "No backend API key is set — configure GEMINI_API_KEY, OPENAI_API_KEY, ANTHROPIC_API_KEY, or TOTALUM_VCAAS_API_KEY in server environment variables."
        : upstreamMessage || `The HYPER builder engine answered ${response.status}.`;
      const normalized = normalizeVcaasError(
        { errorCode: keyRefused ? "INVALID_API_KEY" : undefined, errorMessage: message },
        response.status
      );
      return NextResponse.json(toErrorEnvelope(normalized), { status: normalized.status });
    }

    if (json.errors) {
      await refundReservationIfAny(`Upstream error: ${json.errors.errorCode}`);
      const normalized = normalizeVcaasError(json.errors, response.status);
      return NextResponse.json(toErrorEnvelope(normalized), { status: normalized.status });
    }

    // ── Post-success multi-tenant ownership & audit wiring ──────────────────
    const joined = path.join("/");
    if (req.method === "POST" && (joined === "projects" || joined === "projects/launch")) {
      const createdId = (json.data as { projectId?: string } | null)?.projectId;
      if (createdId) {
        await recordOwnedProject(
          auth.team.userId,
          createdId,
          auth.team.ipAddress,
          joined === "projects/launch" ? "project.launch" : "project.create",
          {
            workspaceId: auth.team.activeWorkspaceId,
            title: typeof parsedBody?.label === "string" ? parsedBody.label : undefined,
            description:
              typeof parsedBody?.description === "string"
                ? parsedBody.description
                : typeof parsedBody?.prompt === "string"
                ? parsedBody.prompt.slice(0, 200)
                : undefined,
          }
        );
      }
    } else if (req.method === "DELETE" && path[0] === "projects" && path.length === 2 && targetProjectId) {
      await deleteOwnedProject(auth.team.userId, targetProjectId, auth.team.ipAddress);
    } else if (req.method === "GET" && joined === "projects" && Array.isArray(json.data)) {
      const owned = await listOwnedProjectIds(auth.team.userId, auth.team.activeWorkspaceId);
      json.data = json.data.filter(
        (item): item is { projectId: string } =>
          Boolean(item && typeof item === "object" && "projectId" in item && owned.has(String((item as { projectId: unknown }).projectId)))
      );
    } else if (req.method === "GET" && joined === "projects/credit-limits/at-limit" && json.data && typeof json.data === "object") {
      const payloadObj = json.data as { projects?: unknown[] };
      if (Array.isArray(payloadObj.projects)) {
        const owned = await listOwnedProjectIds(auth.team.userId, auth.team.activeWorkspaceId);
        payloadObj.projects = payloadObj.projects.filter(
          (item) => Boolean(item && typeof item === "object" && "projectId" in item && owned.has(String((item as { projectId: unknown }).projectId)))
        );
      }
    } else if (req.method !== "GET" && req.method !== "HEAD" && targetProjectId) {
      const sub = path.slice(2).join("/");
      if (sub === "agent/start" || sub === "deployments/deploy" || sub === "secrets" || /^versions\/[^/]+\/recover$/.test(sub)) {
        if (sub === "deployments/deploy" && byocGov?.byocProfile?.byocRunnerWebhookUrl && auth.team.activeWorkspaceId) {
          void dispatchByocDeployHook({
            webhookUrl: byocGov.byocProfile.byocRunnerWebhookUrl,
            webhookSecretEnc: byocGov.byocProfile.byocWebhookSecretEnc,
            workspaceId: auth.team.activeWorkspaceId,
            projectId: targetProjectId,
            region: byocGov.byocProfile.region,
            vpcOrVnetId: byocGov.byocProfile.vpcOrVnetId,
            kmsProvider: byocGov.byocProfile.kmsProvider,
            kmsKeyDigest: byocGov.byocProfile.kmsKeyDigest,
          });
        }
        await recordAuditLog({
          actorUserId: auth.team.userId,
          targetUserId: auth.team.userId,
          action: `vcaas.${sub.replace(/\//g, ".")}`,
          resourceType: "vcaas_project",
          resourceId: targetProjectId,
          ipAddress: auth.team.ipAddress,
          details: byocGov?.byocProfile
            ? {
                workspaceId: auth.team.activeWorkspaceId,
                byocCloudProvider: byocGov.byocProfile.cloudProvider,
                byocRegion: byocGov.byocProfile.region,
                kmsProvider: byocGov.byocProfile.kmsProvider,
              }
            : { workspaceId: auth.team.activeWorkspaceId },
        });
      }
    }

    metric("hyper.vcaas.request", 1, { method: req.method, outcome: "ok" });
    metric("hyper.vcaas.duration_ms", performance.now() - startedAt, { method: req.method, outcome: "ok" });
    return NextResponse.json({ ok: true, data: json.data }, { status: 200 });
  } catch (error) {
    await refundReservationIfAny("Proxy transport failure");
    metric("hyper.vcaas.request", 1, { method: req.method, outcome: "error" });
    metric("hyper.vcaas.duration_ms", performance.now() - startedAt, { method: req.method, outcome: "error" });
    if (error instanceof VcaasPathError) {
      return NextResponse.json(
        { ok: false, error: "Invalid path", code: "VALIDATION", data: null },
        { status: 400 }
      );
    }
    console.error(`[vcaas] ${req.method} proxy failed:`, error);
    return NextResponse.json(
      { ok: false, error: "Internal server error", code: "UNKNOWN", data: null },
      { status: 500 }
    );
  }
}

export const GET = handleRequest;
export const POST = handleRequest;
export const PUT = handleRequest;
export const DELETE = handleRequest;
export const PATCH = handleRequest;
