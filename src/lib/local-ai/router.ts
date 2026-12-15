import crypto from "node:crypto";
import { isLocalRunActive, startLocalAgentRun, stopLocalAgentRun } from "@/lib/local-ai/engine";
import {
  deleteLocalProjectFromDb,
  hydrateLocalProjectFromDb,
  listLocalProjectsWithDb,
  syncLocalProjectToDb,
} from "@/lib/local-ai/pg-sync";
import { resolveLocalProviderAndModel } from "@/lib/local-ai/providers";
import {
  appendProjectLog,
  createLocalProject,
  deleteLocalProject,
  getProjectFileContent,
  getProjectFileTree,
  getVersionDiffText,
  isValidLocalProjectId,
  publishLocalProject,
  readProjectMeta,
  restoreProjectVersion,
  toProjectDetail,
  toProjectSummary,
  writeProjectMeta,
  writeSingleProjectFile,
  type LocalProjectMeta,
} from "@/lib/local-ai/store";
import type { AgentInputFile } from "@/lib/vcaas-types";

function okJson(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify({ errors: null, data }), {
    status,
    headers: { "Content-Type": "application/json", ...extraHeaders },
  });
}

function errJson(errorCode: string, errorMessage: string, status = 400): Response {
  return new Response(JSON.stringify({ errors: { errorCode, errorMessage }, data: null }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function parseJsonBody(options: RequestInit): Record<string, unknown> {
  if (typeof options.body !== "string" || !options.body.trim()) return {};
  try {
    return JSON.parse(options.body) as Record<string, unknown>;
  } catch {
    return {};
  }
}

async function loadProjectRecovered(projectId: string): Promise<LocalProjectMeta | null> {
  const meta = (await hydrateLocalProjectFromDb(projectId, "dev")) ?? readProjectMeta(projectId);
  if (!meta) return null;
  if (meta.agentProcessStatus === "init" && !isLocalRunActive(projectId)) {
    const startedMs = meta.currentRun?.startedAt ? Date.parse(meta.currentRun.startedAt) : 0;
    // Across serverless containers another Lambda may run executeRun via waitUntil up to 3 minutes;
    // only mark as orphaned/stale once 180 seconds have elapsed without completion.
    if (!startedMs || Date.now() - startedMs > 180_000) {
      const finishedAt = new Date().toISOString();
      meta.agentProcessStatus = "done";
      if (meta.currentRun && meta.currentRun.state === "running") {
        meta.currentRun.state = "failed";
        meta.currentRun.stage = "failed";
        meta.currentRun.failure = "RUN_INTERRUPTED";
        meta.currentRun.finishedAt = finishedAt;
      }
      const timeoutMsg = {
        id: `msg_${crypto.randomBytes(6).toString("hex")}`,
        author: "agent" as const,
        message: "The build timed out on the serverless worker. Click retry or send another message to resume.",
        messageType: "error" as const,
        createdAt: finishedAt,
      };
      meta.conversation.push(timeoutMsg);
      meta.realtimeConversation = [timeoutMsg];
      writeProjectMeta(meta);
      await syncLocalProjectToDb(projectId, "dev");
    }
  }
  return meta;
}

export async function handleLocalVcaasRequest(
  fullPath: string,
  options: RequestInit = {},
  origin?: string
): Promise<Response> {
  const method = (options.method || "GET").toUpperCase();
  const parsed = new URL(`http://local.internal${fullPath.startsWith("/") ? fullPath : `/${fullPath}`}`);
  const pathname = parsed.pathname.replace(/\/+$/, "") || "/";
  const segments = pathname.split("/").filter(Boolean);
  const query = parsed.searchParams;

  // ── Account / Global routes ──
  if (pathname === "/credit-costs" && method === "GET") {
    return okJson({ creditCosts: {} });
  }

  if (pathname === "/project-groups" && method === "GET") {
    return okJson([]);
  }

  if (pathname === "/webhooks" && method === "GET") {
    return okJson({ webhooks: [] });
  }

  if (pathname === "/domains" && method === "GET") {
    return okJson({ domains: [] });
  }

  if (pathname === "/projects/credit-limits/at-limit" && method === "GET") {
    return okJson({ projects: [] });
  }

  if (pathname === "/usage" && method === "GET") {
    return okJson({ totalCredits: 0, series: [], byFeature: [] });
  }

  // ── Projects Collection ──
  if (pathname === "/projects" && method === "GET") {
    let items = await listLocalProjectsWithDb();
    const search = (query.get("search") || "").trim().toLowerCase();
    if (search) {
      items = items.filter(
        (m) =>
          m.projectId.toLowerCase().includes(search) ||
          (m.label || "").toLowerCase().includes(search) ||
          m.description.toLowerCase().includes(search)
      );
    }

    const sortField = query.get("sortField");
    const sortDir = query.get("sortDirection") === "asc" ? 1 : -1;
    items.sort((a, b) => {
      const aVal = sortField === "lastModified" ? a.lastModifiedAt : a.createdAt;
      const bVal = sortField === "lastModified" ? b.lastModifiedAt : b.createdAt;
      return (Date.parse(aVal) - Date.parse(bVal)) * sortDir;
    });

    const total = items.length;
    const skip = Math.max(0, Number(query.get("skip") || 0) || 0);
    const limit = Math.max(1, Math.min(100, Number(query.get("limit") || 100) || 100));
    const paged = items.slice(skip, skip + limit).map((m) => toProjectSummary(m));

    return okJson(paged, 200, {
      "X-Total-Count": String(total),
      "X-Limit": String(limit),
      "X-Skip": String(skip),
      "X-Has-More": String(skip + paged.length < total),
    });
  }

  if (pathname === "/projects" && method === "POST") {
    const body = parseJsonBody(options);
    const rawId = typeof body.projectId === "string" ? body.projectId.trim() : "";
    if (!rawId) return errJson("MISSING_PROJECT_ID", "Project id is required", 400);
    if (!isValidLocalProjectId(rawId)) {
      return errJson("INVALID_PROJECT_NAME", "Project name must use lowercase letters, numbers, and hyphens (3-35 chars).", 400);
    }
    await hydrateLocalProjectFromDb(rawId, "dev");

    const { meta, requestedProjectId } = createLocalProject({
      projectId: rawId,
      label: typeof body.label === "string" ? body.label : undefined,
      description: typeof body.description === "string" ? body.description : "",
      groupId: typeof body.groupId === "string" ? body.groupId : undefined,
    });
    await syncLocalProjectToDb(meta.projectId, "dev");

    return okJson({
      ...toProjectDetail(meta, origin),
      ...(requestedProjectId ? { requestedProjectId } : {}),
    });
  }

  if (pathname === "/projects/launch" && method === "POST") {
    const body = parseJsonBody(options);
    const rawId = typeof body.projectId === "string" ? body.projectId.trim() : "";
    const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    const aiProvider = typeof body.aiProvider === "string" ? body.aiProvider : undefined;
    const aiModel = typeof body.aiModel === "string" ? body.aiModel : undefined;

    if (!rawId) return errJson("MISSING_PROJECT_ID", "Project id is required", 400);
    if (!prompt) return errJson("MISSING_PROMPT", "Prompt is required", 400);
    if (!isValidLocalProjectId(rawId)) {
      return errJson("INVALID_PROJECT_NAME", "Project name must use lowercase letters, numbers, and hyphens (3-35 chars).", 400);
    }

    const resolved = resolveLocalProviderAndModel(aiProvider, aiModel);
    if (!resolved) {
      return errJson(
        "INVALID_API_KEY",
        "No AI provider key is configured. Add GEMINI_API_KEY, OPENAI_API_KEY, or ANTHROPIC_API_KEY to .env.local and restart the server.",
        401
      );
    }

    const secrets = Array.isArray(body.secrets)
      ? (body.secrets as { secretName: string; secretValue: string; environment?: string }[])
      : undefined;

    await hydrateLocalProjectFromDb(rawId, "dev");

    const { meta, requestedProjectId } = createLocalProject({
      projectId: rawId,
      label: typeof body.label === "string" ? body.label : undefined,
      description: typeof body.description === "string" ? body.description : prompt.slice(0, 200),
      groupId: typeof body.groupId === "string" ? body.groupId : undefined,
      secrets,
    });

    const runResult = await startLocalAgentRun({
      projectId: meta.projectId,
      prompt,
      aiProvider: resolved.provider,
      aiModel: resolved.model,
    });

    if ("errorCode" in runResult) {
      return errJson(runResult.errorCode, runResult.errorMessage, runResult.status);
    }

    const refreshed = (await loadProjectRecovered(meta.projectId)) || meta;
    return okJson({
      projectId: refreshed.projectId,
      ...(requestedProjectId ? { requestedProjectId } : {}),
      description: refreshed.description,
      plan: "api",
      createdAt: refreshed.createdAt,
      label: refreshed.label,
      groupId: refreshed.groupId,
      dataResidency: "global",
      engineVersion: "v2",
      files: [],
      secrets: refreshed.secrets.map(({ _id, secretName, environment }) => ({ _id, secretName, environment })),
      agent: {
        started: true,
        status: "init",
        runId: runResult.runId,
        message: `Building with ${runResult.provider} (${runResult.model}).`,
        expectedMinutes: 1,
        expectedFinishAt: new Date(Date.now() + 60_000).toISOString(),
      },
      warnings: [],
    });
  }

  // ── Per-Project Routes: /projects/:projectId/... ──
  if (segments[0] !== "projects" || !segments[1]) {
    return errJson("UNKNOWN_ENDPOINT", `Unsupported local endpoint: ${pathname}`, 404);
  }

  const projectId = decodeURIComponent(segments[1]);
  const sub = segments.slice(2);
  const meta = await loadProjectRecovered(projectId);
  if (!meta) {
    return errJson("PROJECT_NOT_FOUND", `Project "${projectId}" not found.`, 404);
  }

  // /projects/:id
  if (sub.length === 0) {
    if (method === "GET") return okJson(toProjectDetail(meta, origin));
    if (method === "PATCH") {
      const body = parseJsonBody(options);
      if ("label" in body) meta.label = typeof body.label === "string" ? body.label : undefined;
      if ("description" in body) meta.description = typeof body.description === "string" ? body.description : "";
      if ("groupId" in body) meta.groupId = typeof body.groupId === "string" ? body.groupId : undefined;
      meta.lastModifiedAt = new Date().toISOString();
      writeProjectMeta(meta);
      await syncLocalProjectToDb(projectId, "dev");
      return okJson(toProjectDetail(meta, origin));
    }
    if (method === "DELETE") {
      await stopLocalAgentRun(projectId);
      deleteLocalProject(projectId);
      await deleteLocalProjectFromDb(projectId);
      return okJson({ deleted: true });
    }
  }

  const subPath = sub.join("/");

  // ── Agent Routes ──
  if (subPath === "agent/start" && method === "POST") {
    const body = parseJsonBody(options);
    const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    if (!prompt) return errJson("MISSING_PROMPT", "Prompt is required", 400);

    const inputFiles = Array.isArray(body.inputFiles) ? (body.inputFiles as AgentInputFile[]) : [];
    const aiProvider = typeof body.aiProvider === "string" ? body.aiProvider : undefined;
    const aiModel = typeof body.aiModel === "string" ? body.aiModel : undefined;
    const mode = body.mode === "plan" || body.mode === "chat" ? body.mode : "build";

    const res = await startLocalAgentRun({ projectId, prompt, inputFiles, aiProvider, aiModel, mode });
    if ("errorCode" in res) return errJson(res.errorCode, res.errorMessage, res.status);

    return okJson({
      projectId,
      status: "init",
      runId: res.runId,
      message: `Building with ${res.provider} (${res.model}).`,
      expectedMinutes: 1,
      expectedFinishAt: new Date(Date.now() + 60_000).toISOString(),
    });
  }

  if (subPath === "agent/status" && method === "GET") {
    return okJson({
      projectId,
      status: meta.agentProcessStatus,
      startedAt: meta.currentRun?.startedAt ?? null,
      runId: meta.currentRun?.runId,
      realtimeConversation: meta.realtimeConversation,
      creditsSpent: 0,
      expectedMinutes: meta.agentProcessStatus === "init" ? 1 : null,
      expectedFinishAt: null,
      multiPrompt: null,
    });
  }

  if (subPath === "agent/progress" && method === "GET") {
    return okJson(meta.currentRun);
  }

  if (subPath === "agent/full-conversation" && method === "GET") {
    const all = meta.conversation;
    const limitParam = query.get("limit");
    const offsetParam = Number(query.get("offsetFromEnd") || 0) || 0;
    if (!limitParam) {
      return okJson({ conversation: all });
    }
    const limit = Math.max(1, Number(limitParam) || 60);
    const end = Math.max(0, all.length - offsetParam);
    const start = Math.max(0, end - limit);
    return okJson({
      conversation: all.slice(start, end),
      totalCount: all.length,
      hasMore: start > 0,
    });
  }

  if (subPath === "agent/stop" && method === "POST") {
    await stopLocalAgentRun(projectId);
    return okJson({ stopped: true });
  }

  if (subPath === "agent/clear-context" && method === "POST") {
    meta.contextClearPending = true;
    writeProjectMeta(meta);
    await syncLocalProjectToDb(projectId, "dev");
    return okJson({ message: "Agent context will reset on the next prompt." });
  }

  if (subPath === "agent/server/start-or-restart" && method === "POST") {
    appendProjectLog(projectId, "Local preview server ready.");
    return okJson({ status: "Active" });
  }

  if (subPath === "state" && method === "GET") {
    return okJson({ preview: { versionId: meta.versions[0]?._id ?? null } });
  }

  // ── Files & Rebuild ──
  if (subPath === "files/tree" && method === "GET") {
    const tree = getProjectFileTree(projectId, {
      path: query.get("path") || undefined,
      limit: query.get("limit") ? Number(query.get("limit")) : undefined,
      offset: query.get("offset") ? Number(query.get("offset")) : undefined,
    });
    return okJson(tree);
  }

  if (subPath === "files/content" && method === "GET") {
    const filePath = query.get("path") || "";
    const content = getProjectFileContent(projectId, filePath);
    if (!content) return errJson("FILE_NOT_FOUND", `File "${filePath}" not found`, 404);
    return okJson(content);
  }

  if (subPath === "files/content" && method === "PUT") {
    const body = parseJsonBody(options);
    const filePath = typeof body.path === "string" ? body.path : "";
    const content = typeof body.content === "string" ? body.content : "";
    const encoding = body.encoding === "base64" ? "base64" : "utf8";
    if (!filePath) return errJson("MISSING_FILE_PATH", "File path is required", 400);
    const buf = Buffer.from(content, encoding);
    const result = writeSingleProjectFile(projectId, filePath, buf);
    appendProjectLog(projectId, `Saved file ${result.path} (${result.bytesWritten} bytes).`);
    await syncLocalProjectToDb(projectId, "dev");
    return okJson(result);
  }

  if (subPath === "rebuild" && method === "POST") {
    const now = new Date().toISOString();
    meta.rebuild = { status: "success", startedAt: now };
    meta.lastModifiedAt = now;
    writeProjectMeta(meta);
    appendProjectLog(projectId, "Local preview refreshed.");
    await syncLocalProjectToDb(projectId, "dev");
    return okJson({ status: "success", startedAt: now });
  }

  if (subPath === "rebuild/status" && method === "GET") {
    return okJson(meta.rebuild || { status: "idle" });
  }

  // ── Versions ──
  if (subPath === "versions" && method === "GET") {
    const skip = Math.max(0, Number(query.get("skip") || 0) || 0);
    const limit = Math.max(1, Math.min(100, Number(query.get("limit") || 50) || 50));
    const versions = meta.versions.slice(skip, skip + limit);
    return okJson({ versions, totalCount: meta.versions.length });
  }

  if (sub[0] === "versions" && sub[2] === "recover" && method === "POST") {
    const versionId = decodeURIComponent(sub[1]);
    try {
      const restored = restoreProjectVersion(projectId, versionId);
      appendProjectLog(projectId, `Restored version ${versionId} -> ${restored._id}.`);
      await syncLocalProjectToDb(projectId, "dev");
      return okJson({ status: "success", version: restored });
    } catch (e) {
      return errJson("VERSION_NOT_FOUND", e instanceof Error ? e.message : "Could not restore version", 404);
    }
  }

  if (subPath === "version-diff" && method === "GET") {
    const commitSha = query.get("commitSha") || "";
    const diff = getVersionDiffText(projectId, commitSha);
    return okJson({ commitSha, diff });
  }

  // ── Deployments ──
  if (subPath === "deployments/deploy" && method === "POST") {
    const dep = publishLocalProject(projectId);
    await syncLocalProjectToDb(projectId, "live");
    return okJson({
      projectId,
      status: dep.status,
      deploymentId: dep.deploymentId,
      message: "Published locally.",
    });
  }

  if (subPath === "deployments/status" && method === "GET") {
    const detail = toProjectDetail(meta, origin);
    return okJson({
      status: meta.deployment?.status ?? null,
      createdAt: meta.deployment?.createdAt ?? null,
      deploymentId: meta.deployment?.deploymentId,
      step: meta.deployment ? "done" : undefined,
      liveUrl: detail.productionProjectUrl,
    });
  }

  // ── Logs ──
  if (subPath === "backend/dev/logs" && method === "GET") {
    return okJson({ logs: meta.logs.join("\n") });
  }

  if (subPath === "backend/prod/logs" && method === "GET") {
    const lines = meta.deployment
      ? meta.logs.filter((l) => l.includes("Published") || l.includes("deployment"))
      : [];
    return okJson({ logs: lines.join("\n"), records: lines.map((line) => ({ message: line })) });
  }

  // ── Secrets & .env ──
  if (subPath === "secrets" && method === "POST") {
    const body = parseJsonBody(options);
    const secretName = typeof body.secretName === "string" ? body.secretName.trim() : "";
    const secretValue = typeof body.secretValue === "string" ? body.secretValue : "";
    const environment =
      body.environment === "development" || body.environment === "production" ? body.environment : "both";
    if (!secretName || !secretValue) {
      return errJson("MISSING_SECRET_FIELDS", "secretName and secretValue are required", 400);
    }
    const existingIdx = meta.secrets.findIndex((s) => s.secretName === secretName && s.environment === environment);
    const record = {
      _id: existingIdx >= 0 ? meta.secrets[existingIdx]._id : `sec_${crypto.randomBytes(5).toString("hex")}`,
      secretName,
      secretValue,
      environment,
    } as const;
    if (existingIdx >= 0) meta.secrets[existingIdx] = record;
    else meta.secrets.push(record);
    writeProjectMeta(meta);
    await syncLocalProjectToDb(projectId, "dev");
    return okJson({ _id: record._id, secretName: record.secretName, environment: record.environment });
  }

  if (sub[0] === "secrets" && sub.length === 2 && method === "DELETE") {
    const secretId = decodeURIComponent(sub[1]);
    meta.secrets = meta.secrets.filter((s) => s._id !== secretId);
    writeProjectMeta(meta);
    await syncLocalProjectToDb(projectId, "dev");
    return okJson({ deleted: true });
  }

  if (subPath === "env" && method === "GET") {
    const envTarget = query.get("env") === "live" ? "production" : "development";
    const lines = meta.secrets
      .filter((s) => s.environment === "both" || s.environment === envTarget)
      .map((s) => `${s.secretName}=${s.secretValue}`);
    return new Response(lines.join("\n"), {
      status: 200,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  // ── Graceful Local Stubs for Optional Cloud-Only Integrations ──
  if (subPath === "github/status" && method === "GET") {
    return okJson({ connected: false, repositoryFullName: null });
  }
  if (subPath === "github/pull-status" && method === "GET") {
    return okJson({ status: "idle" });
  }
  if (subPath === "figma/status" && method === "GET") {
    return okJson({ connected: false });
  }
  if (subPath === "usage" && method === "GET") {
    return okJson({ totalCredits: 0, series: [], byFeature: [] });
  }
  if (subPath === "limits" && method === "GET") {
    return okJson({ features: {} });
  }
  if (subPath === "credit-limits" && method === "GET") {
    return okJson({
      creditLimits: { maxDevelopmentCreditsPerMonth: null, maxInfrastructureCreditsPerMonth: null },
      currentMonthSpend: { development: 0, infrastructure: 0 },
    });
  }
  if (subPath === "database/schema" && method === "GET") {
    return okJson({ tables: [] });
  }
  if (subPath === "database/usage" && method === "GET") {
    return okJson({ storageBytes: 0, rowsCount: 0, creditsThisMonth: 0 });
  }
  if (subPath === "analytics/site" && method === "GET") {
    return okJson({ pageviews: 0, visitors: 0, series: [], topPages: [] });
  }
  if (subPath === "cron-jobs" && method === "GET") {
    return okJson({ items: [] });
  }
  if (subPath === "api-keys" && method === "GET") {
    return okJson({ keys: [] });
  }
  if (subPath === "mobile/builds" && method === "GET") {
    return okJson({ builds: [] });
  }
  if (subPath === "mobile/stores" && method === "GET") {
    return okJson({ googlePlay: null, appStore: null });
  }
  if (subPath === "mobile/store-uploads" && method === "GET") {
    return okJson({ uploads: [] });
  }
  if (subPath === "mobile/settings" && method === "GET") {
    return okJson({ appName: meta.label || projectId });
  }
  if (subPath === "mobile/signing/codemagic" && method === "GET") {
    return okJson({ configured: false });
  }
  if (subPath === "payments/status" && method === "GET") {
    return okJson({ connected: false, mode: "test" });
  }
  if (subPath === "webhook" && method === "GET") {
    return okJson({ url: null });
  }
  if (subPath === "agent/system-prompt" && method === "GET") {
    return okJson({ systemPrompt: "" });
  }
  if (subPath === "agent/mcp-servers" && method === "GET") {
    return okJson({ servers: [] });
  }

  return errJson("NOT_SUPPORTED_IN_LOCAL_MODE", `"${subPath}" requires a Totalum Cloud API key (TOTALUM_VCAAS_API_KEY).`, 400);
}
