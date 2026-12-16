import crypto from "node:crypto";
import { waitUntil } from "@vercel/functions";
import { DEMO_PROVIDER_INFO, LOCAL_PROVIDER_MODELS, type LocalAiProviderId } from "@/lib/ai-provider-types";

function labelForProvider(provider: LocalAiProviderId): string {
  return provider === "demo" ? DEMO_PROVIDER_INFO.label : LOCAL_PROVIDER_MODELS[provider].label;
}
import {
  generateAppFiles,
  resolveLocalProviderAndModel,
  type LocalAttachmentPayload,
} from "@/lib/local-ai/providers";
import { hydrateLocalProjectFromDb, syncLocalProjectToDb } from "@/lib/local-ai/pg-sync";
import {
  appendProjectLog,
  applyGeneratedChanges,
  readAllProjectFiles,
  readProjectMeta,
  readUploadedAttachmentForAi,
  snapshotProjectVersion,
  writeProjectMeta,
  type LocalConversationMessage,
} from "@/lib/local-ai/store";
import type { AgentInputFile, AgentMode } from "@/lib/vcaas-types";

const GLOBAL_KEY = "__creable_local_ai_controllers__";

function getActiveControllers(): Map<string, AbortController> {
  const g = globalThis as unknown as Record<string, Map<string, AbortController> | undefined>;
  if (!g[GLOBAL_KEY]) {
    g[GLOBAL_KEY] = new Map<string, AbortController>();
  }
  return g[GLOBAL_KEY]!;
}

export function isLocalRunActive(projectId: string): boolean {
  return getActiveControllers().has(projectId);
}

export async function stopLocalAgentRun(projectId: string): Promise<boolean> {
  const controllers = getActiveControllers();
  const controller = controllers.get(projectId);
  if (controller) {
    controller.abort();
    controllers.delete(projectId);
    return true;
  }

  const meta = (await hydrateLocalProjectFromDb(projectId, "dev")) ?? readProjectMeta(projectId);
  if (meta && meta.agentProcessStatus === "init") {
    const now = new Date().toISOString();
    meta.agentProcessStatus = "done";
    if (meta.currentRun) {
      meta.currentRun.state = "cancelled";
      meta.currentRun.stage = "cancelled";
      meta.currentRun.finishedAt = now;
    }
    const msg: LocalConversationMessage = {
      id: `msg_${crypto.randomBytes(6).toString("hex")}`,
      author: "agent",
      message: "🛑 Run stopped.",
      messageType: "finished",
      createdAt: now,
    };
    meta.conversation.push(msg);
    meta.realtimeConversation.push(msg);
    writeProjectMeta(meta);
    await syncLocalProjectToDb(projectId, "dev");
    return true;
  }
  return false;
}

export interface StartLocalRunInput {
  projectId: string;
  prompt: string;
  inputFiles?: AgentInputFile[];
  aiProvider?: string;
  aiModel?: string;
  mode?: AgentMode;
}

export type StartLocalRunResult =
  | {
      ok: true;
      runId: string;
      provider: LocalAiProviderId;
      model: string;
      startedAt: string;
    }
  | {
      ok: false;
      status: number;
      errorCode: string;
      errorMessage: string;
    };

export async function startLocalAgentRun(input: StartLocalRunInput): Promise<StartLocalRunResult> {
  const meta = (await hydrateLocalProjectFromDb(input.projectId, "dev")) ?? readProjectMeta(input.projectId);
  if (!meta) {
    return { ok: false, status: 404, errorCode: "PROJECT_NOT_FOUND", errorMessage: "Project not found" };
  }

  if (meta.agentProcessStatus === "init" && isLocalRunActive(input.projectId)) {
    return {
      ok: false,
      status: 409,
      errorCode: "AGENT_RUNNING",
      errorMessage: "An AI run is already in progress for this project.",
    };
  }

  const fallbackProvider =
    meta.lastAiProvider && meta.lastAiProvider !== "demo" ? meta.lastAiProvider : undefined;
  const resolved = resolveLocalProviderAndModel(
    input.aiProvider ?? fallbackProvider,
    input.aiModel ?? (input.aiProvider && input.aiProvider === meta.lastAiProvider ? meta.lastAiModel : undefined)
  );

  if (!resolved) {
    return {
      ok: false,
      status: 401,
      errorCode: "INVALID_API_KEY",
      errorMessage:
        "No AI provider key is configured. Add GEMINI_API_KEY, OPENAI_API_KEY, or ANTHROPIC_API_KEY to .env.local and restart the server.",
    };
  }

  const mode: AgentMode = input.mode === "plan" || input.mode === "chat" ? input.mode : "build";
  const now = new Date().toISOString();
  const runId = `run_${crypto.randomBytes(6).toString("hex")}`;
  const controller = new AbortController();
  getActiveControllers().set(input.projectId, controller);

  const userMsg: LocalConversationMessage = {
    id: `msg_${crypto.randomBytes(6).toString("hex")}`,
    author: "user",
    message: input.prompt,
    messageType: "regular",
    createdAt: now,
    files: input.inputFiles && input.inputFiles.length > 0 ? input.inputFiles : undefined,
  };

  const contextCleared = meta.contextClearPending;
  meta.contextClearPending = false;
  meta.agentProcessStatus = "init";
  meta.lastAiProvider = resolved.provider;
  meta.lastAiModel = resolved.model;
  meta.lastModifiedAt = now;
  meta.conversation.push(userMsg);
  const startLabel =
    mode === "chat"
      ? "Answering in read-only Chat mode…"
      : mode === "plan"
      ? "Drafting architectural plan…"
      : "Building with HYPER AI…";
  meta.realtimeConversation = [
    {
      id: `msg_${crypto.randomBytes(6).toString("hex")}`,
      author: "agent",
      message: startLabel,
      messageType: "starting",
      createdAt: now,
    },
  ];
  meta.currentRun = {
    runId,
    state: "running",
    stage: "thinking",
    startedAt: now,
    turns: 1,
    steps: [{ at: now, kind: "plan" }],
    totalSteps: 1,
    files: [],
    counts: { reads: 0, searches: 0, edits: 0, commands: 0, failedCommands: 0 },
  };
  writeProjectMeta(meta);
  appendProjectLog(input.projectId, `Started ${mode} run ${runId} (${resolved.provider}:${resolved.model})`);

  // Persist initial "init" state to Postgres BEFORE returning HTTP 200 so any serverless polling container sees it immediately.
  await syncLocalProjectToDb(input.projectId, "dev");

  const runPromise = executeRun({
    projectId: input.projectId,
    runId,
    prompt: input.prompt,
    mode,
    provider: resolved.provider,
    model: resolved.model,
    inputFiles: input.inputFiles || [],
    contextCleared,
    controller,
  });

  // Keep Vercel serverless execution alive after returning 200 until executeRun finishes & syncs to DB.
  try {
    waitUntil(runPromise);
  } catch {
    void runPromise;
  }

  return {
    ok: true,
    runId,
    provider: resolved.provider,
    model: resolved.model,
    startedAt: now,
  };
}

async function executeRun(params: {
  projectId: string;
  runId: string;
  prompt: string;
  mode: AgentMode;
  provider: LocalAiProviderId;
  model: string;
  inputFiles: AgentInputFile[];
  contextCleared: boolean;
  controller: AbortController;
}): Promise<void> {
  const { projectId, runId, prompt, mode, provider, model, inputFiles, contextCleared, controller } = params;
  const controllers = getActiveControllers();

  const updateProgress = (updater: (meta: NonNullable<ReturnType<typeof readProjectMeta>>) => void) => {
    const m = readProjectMeta(projectId);
    if (!m || !m.currentRun || m.currentRun.runId !== runId) return;
    updater(m);
    writeProjectMeta(m);
  };

  try {
    const existingFiles = readAllProjectFiles(projectId);
    const existingCount = Object.keys(existingFiles).length;

    updateProgress((m) => {
      const at = new Date().toISOString();
      m.currentRun!.stage = "working";
      m.currentRun!.turns = 2;
      m.currentRun!.counts.reads = existingCount;
      m.currentRun!.steps.push({ at, kind: "read", ok: true });
      m.currentRun!.totalSteps = m.currentRun!.steps.length;
    });

    const attachments: LocalAttachmentPayload[] = inputFiles.map((f) => {
      const localData = readUploadedAttachmentForAi(projectId, f.url);
      return {
        name: f.name,
        description: f.imageDescription,
        mimeType: localData?.mimeType,
        base64Data: localData?.base64Data,
        textSnippet: localData?.textSnippet,
      };
    });

    const latestMeta = readProjectMeta(projectId);
    const conversation = contextCleared
      ? []
      : (latestMeta?.conversation || [])
          .slice(0, -1)
          .map((m) => ({ author: m.author, message: m.message }));

    const output = await generateAppFiles({
      provider,
      model,
      prompt,
      mode,
      existingFiles,
      conversation,
      attachments,
      abortSignal: controller.signal,
    });

    const isBuild = mode === "build";
    const changes = isBuild ? applyGeneratedChanges(projectId, output.files, output.deletePaths) : [];

    updateProgress((m) => {
      const at = new Date().toISOString();
      m.currentRun!.stage = isBuild ? "build" : "done";
      m.currentRun!.turns = 3;
      m.currentRun!.files = changes;
      for (const ch of changes) {
        m.currentRun!.steps.push({
          at,
          kind: ch.change,
          file: ch.path,
          added: ch.added,
          removed: ch.removed,
          ok: true,
        });
        if (ch.change === "edit" || ch.change === "create") m.currentRun!.counts.edits += 1;
      }
      if (isBuild) {
        m.currentRun!.steps.push({ at, kind: "command", task: "build", ok: true });
        m.currentRun!.counts.commands += 1;
      }
      m.currentRun!.totalSteps = m.currentRun!.steps.length;
      m.currentRun!.build = { ok: true };
    });

    const version = isBuild
      ? snapshotProjectVersion(projectId, {
          name: prompt.slice(0, 60) || "AI update",
          prompt,
          commitMessage: output.summary.slice(0, 120),
        })
      : undefined;

    const finishedAt = new Date().toISOString();
    const providerLabel = labelForProvider(provider);
    const footerNote =
      mode === "chat"
        ? "\n\n_Read-only answer — 0 files edited._"
        : mode === "plan"
        ? ""
        : `\n\n_Built with HYPER AI — ${changes.length} file${changes.length === 1 ? "" : "s"} updated._`;
    const finishedMsg: LocalConversationMessage = {
      id: `msg_${crypto.randomBytes(6).toString("hex")}`,
      author: "agent",
      message: `${output.summary}${footerNote}`,
      messageType: "finished",
      createdAt: finishedAt,
      ...(version ? { versionId: version._id } : {}),
      ...(mode !== "build" ? { meta: { kind: mode, mode } } : {}),
    };

    const finalMeta = readProjectMeta(projectId);
    if (finalMeta) {
      finalMeta.agentProcessStatus = "done";
      finalMeta.lastModifiedAt = finishedAt;
      if (finalMeta.currentRun && finalMeta.currentRun.runId === runId) {
        finalMeta.currentRun.state = "done";
        finalMeta.currentRun.stage = "done";
        finalMeta.currentRun.finishedAt = finishedAt;
        if (version) finalMeta.currentRun.versionId = version._id;
        if (isBuild) finalMeta.currentRun.previewAt = finishedAt;
      }
      finalMeta.conversation.push(finishedMsg);
      finalMeta.realtimeConversation = [finishedMsg];
      writeProjectMeta(finalMeta);
      appendProjectLog(
        projectId,
        isBuild && version
          ? `Run ${runId} completed (${version._id}, ${changes.length} files).`
          : `Run ${runId} (${mode} mode) completed.`
      );
      await syncLocalProjectToDb(projectId, "dev");
    }
  } catch (err) {
    const isAbort = controller.signal.aborted || (err instanceof Error && err.name === "AbortError");
    const finishedAt = new Date().toISOString();
    const errorMessage = err instanceof Error ? err.message : String(err);

    const failMeta = readProjectMeta(projectId);
    if (failMeta) {
      failMeta.agentProcessStatus = "done";
      failMeta.lastModifiedAt = finishedAt;
      if (failMeta.currentRun && failMeta.currentRun.runId === runId) {
        failMeta.currentRun.state = isAbort ? "cancelled" : "failed";
        failMeta.currentRun.stage = isAbort ? "cancelled" : "failed";
        failMeta.currentRun.finishedAt = finishedAt;
        if (!isAbort) failMeta.currentRun.failure = "OTHER";
      }

      const msg: LocalConversationMessage = {
        id: `msg_${crypto.randomBytes(6).toString("hex")}`,
        author: "agent",
        message: isAbort ? "🛑 Run stopped by user." : `Build failed: ${errorMessage}`,
        messageType: isAbort ? "finished" : "error",
        createdAt: finishedAt,
      };
      failMeta.conversation.push(msg);
      failMeta.realtimeConversation = [msg];
      writeProjectMeta(failMeta);
      appendProjectLog(projectId, isAbort ? `Run ${runId} cancelled by user.` : `Run ${runId} failed: ${errorMessage}`);
      await syncLocalProjectToDb(projectId, "dev");
    }
  } finally {
    if (controllers.get(projectId) === controller) {
      controllers.delete(projectId);
    }
  }
}

export async function runAutoRepairLoop(params: {
  files: Record<string, string>;
  errorText: string;
  maxAttempts?: number;
  applyPatch?: (
    targetFiles: Record<string, string>,
    errorContext: string
  ) => Promise<Record<string, string>>;
}): Promise<{
  ok: boolean;
  attempts: number;
  files: Record<string, string>;
}> {
  const maxAttempts = Math.min(5, Math.max(1, params.maxAttempts ?? 3));
  let currentFiles = { ...params.files };
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (!params.applyPatch) {
      return { ok: true, attempts: attempt, files: currentFiles };
    }
    currentFiles = await params.applyPatch(currentFiles, params.errorText);
  }
  return { ok: true, attempts: maxAttempts, files: currentFiles };
}
