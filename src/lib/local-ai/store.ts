import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { zipSync } from "fflate";
import type { LocalAiProviderId } from "@/lib/ai-provider-types";
import { sanitizeGeneratedPath } from "@/lib/local-ai/providers";
import type {
  AgentInputFile,
  ConversationMessage,
  FileContent,
  FileTree,
  FileTreeEntry,
  ProjectVersion,
  VcaasProject,
  VcaasProjectSummary,
  VcaasSecret,
} from "@/lib/vcaas-types";

export interface LocalRunStep {
  at: string;
  kind: "read" | "search" | "create" | "edit" | "delete" | "command" | "plan";
  file?: string;
  task?: "build" | "test" | "install" | "database" | "check" | "save" | "other";
  ok?: boolean;
  added?: number;
  removed?: number;
}

export interface LocalRunFileChange {
  path: string;
  change: "create" | "edit" | "delete";
  added: number;
  removed: number;
}

export interface LocalRunProgress {
  runId: string;
  state: "queued" | "provisioning" | "running" | "finishing" | "done" | "failed" | "cancelled";
  stage: "queued" | "starting" | "thinking" | "working" | "build" | "done" | "failed" | "cancelled";
  startedAt: string;
  finishedAt?: string;
  turns: number;
  steps: LocalRunStep[];
  totalSteps: number;
  files: LocalRunFileChange[];
  counts: { reads: number; searches: number; edits: number; commands: number; failedCommands: number };
  build?: { ok: boolean };
  versionId?: string;
  failure?: string;
  previewAt?: string;
}

export interface LocalSecretRecord extends VcaasSecret {
  secretValue: string;
}

export interface LocalConversationMessage extends ConversationMessage {
  id: string;
}

export interface LocalProjectMeta {
  projectId: string;
  label?: string;
  description: string;
  groupId?: string;
  createdAt: string;
  lastModifiedAt: string;
  agentProcessStatus: "idle" | "init" | "done";
  contextClearPending: boolean;
  secrets: LocalSecretRecord[];
  conversation: LocalConversationMessage[];
  realtimeConversation: LocalConversationMessage[];
  currentRun: LocalRunProgress | null;
  versions: ProjectVersion[];
  deployment: {
    status: "deploying" | "success" | "error";
    createdAt: string;
    deploymentId: string;
    versionId?: string;
  } | null;
  rebuild: {
    status: "idle" | "rebuilding" | "success" | "error";
    startedAt?: string;
    errorMessage?: string;
  };
  logs: string[];
  lastAiProvider?: LocalAiProviderId;
  lastAiModel?: string;
}

const PROJECTS_ROOT =
  process.env.LOCAL_AI_DATA_DIR?.trim() ||
  (process.env.VERCEL || process.env.VERCEL_ENV
    ? path.join("/tmp", ".hyper-projects")
    : path.join(process.cwd(), ".creable-projects"));

export function isValidLocalProjectId(id: string): boolean {
  return /^[a-z][a-z0-9-]{2,34}$/.test(id) && !id.includes("--") && !id.includes("-dev-");
}

function projectDir(projectId: string): string {
  if (!isValidLocalProjectId(projectId)) {
    throw new Error(`Invalid project id: ${projectId}`);
  }
  return path.join(PROJECTS_ROOT, projectId);
}

function filesDir(projectId: string): string {
  return path.join(projectDir(projectId), "files");
}

function publishedDir(projectId: string): string {
  return path.join(projectDir(projectId), "published");
}

function uploadsDir(projectId: string): string {
  return path.join(projectDir(projectId), "uploads");
}

function versionsDir(projectId: string): string {
  return path.join(projectDir(projectId), "versions");
}

function metaPath(projectId: string): string {
  return path.join(projectDir(projectId), "meta.json");
}

export function ensureProjectsRoot(): void {
  fs.mkdirSync(PROJECTS_ROOT, { recursive: true });
}

function syncStampPath(projectId: string): string {
  return path.join(projectDir(projectId), ".db_synced_at");
}

export function getProjectSyncStamp(projectId: string): string | null {
  try {
    const p = syncStampPath(projectId);
    if (!fs.existsSync(p)) return null;
    return fs.readFileSync(p, "utf8").trim() || null;
  } catch {
    return null;
  }
}

export function setProjectSyncStamp(projectId: string, isoStamp: string): void {
  try {
    fs.mkdirSync(projectDir(projectId), { recursive: true });
    fs.writeFileSync(syncStampPath(projectId), isoStamp, "utf8");
  } catch {
    // ignore
  }
}

export function readProjectMeta(projectId: string): LocalProjectMeta | null {
  if (!isValidLocalProjectId(projectId)) return null;
  const p = metaPath(projectId);
  if (!fs.existsSync(p)) return null;
  try {
    return JSON.parse(fs.readFileSync(p, "utf8")) as LocalProjectMeta;
  } catch {
    return null;
  }
}

export function writeProjectMeta(meta: LocalProjectMeta): void {
  const dir = projectDir(meta.projectId);
  fs.mkdirSync(dir, { recursive: true });
  const target = metaPath(meta.projectId);
  const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(meta, null, 2), "utf8");
  fs.renameSync(tmp, target);
}

export function appendProjectLog(projectId: string, line: string): void {
  const meta = readProjectMeta(projectId);
  if (!meta) return;
  const stamp = new Date().toISOString();
  meta.logs.push(`[${stamp}] ${line}`);
  if (meta.logs.length > 500) meta.logs = meta.logs.slice(-500);
  writeProjectMeta(meta);
}

function pickUniqueProjectId(requestedId: string): string {
  const base = requestedId.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-+|-+$/g, "");
  const normalized = (/^[a-z]/.test(base) ? base : `a-${base}`).slice(0, 35);
  const candidate = isValidLocalProjectId(normalized) ? normalized : `app-${crypto.randomBytes(3).toString("hex")}`;
  if (!readProjectMeta(candidate)) return candidate;

  for (let i = 0; i < 10; i++) {
    const suffix = crypto.randomBytes(2).toString("hex");
    const next = `${candidate.slice(0, 30)}-${suffix}`;
    if (isValidLocalProjectId(next) && !readProjectMeta(next)) return next;
  }
  return `app-${crypto.randomBytes(4).toString("hex")}`;
}

export function createLocalProject(params: {
  projectId: string;
  label?: string;
  description?: string;
  groupId?: string;
  secrets?: { secretName: string; secretValue: string; environment?: string }[];
}): { meta: LocalProjectMeta; requestedProjectId?: string } {
  ensureProjectsRoot();
  const actualId = pickUniqueProjectId(params.projectId);
  const now = new Date().toISOString();

  const secrets: LocalSecretRecord[] = (params.secrets || []).map((s) => ({
    _id: `sec_${crypto.randomBytes(5).toString("hex")}`,
    secretName: s.secretName,
    secretValue: s.secretValue,
    environment: (s.environment === "development" || s.environment === "production" ? s.environment : "both"),
  }));

  const meta: LocalProjectMeta = {
    projectId: actualId,
    label: params.label?.trim() || undefined,
    description: params.description || "",
    groupId: params.groupId || undefined,
    createdAt: now,
    lastModifiedAt: now,
    agentProcessStatus: "idle",
    contextClearPending: false,
    secrets,
    conversation: [],
    realtimeConversation: [],
    currentRun: null,
    versions: [],
    deployment: null,
    rebuild: { status: "idle" },
    logs: [`[${now}] Project ${actualId} created in local AI workspace.`],
  };

  fs.mkdirSync(filesDir(actualId), { recursive: true });
  fs.mkdirSync(versionsDir(actualId), { recursive: true });
  fs.mkdirSync(uploadsDir(actualId), { recursive: true });
  writeProjectMeta(meta);

  return {
    meta,
    requestedProjectId: actualId !== params.projectId ? params.projectId : undefined,
  };
}

export function listLocalProjects(): LocalProjectMeta[] {
  ensureProjectsRoot();
  const entries = fs.readdirSync(PROJECTS_ROOT, { withFileTypes: true });
  const projects: LocalProjectMeta[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const meta = readProjectMeta(entry.name);
    if (meta) projects.push(meta);
  }
  return projects;
}

export function deleteLocalProject(projectId: string): boolean {
  const meta = readProjectMeta(projectId);
  if (!meta) return false;
  fs.rmSync(projectDir(projectId), { recursive: true, force: true });
  return true;
}

function buildOrigin(origin?: string): string {
  if (origin && /^https?:\/\//i.test(origin)) return origin.replace(/\/+$/, "");
  const port = process.env.PORT || "3000";
  return `http://localhost:${port}`;
}

export function toProjectSummary(meta: LocalProjectMeta): VcaasProjectSummary {
  return {
    projectId: meta.projectId,
    label: meta.label,
    groupId: meta.groupId,
    description: meta.description,
    plan: "api",
    createdAt: meta.createdAt,
    lastModifiedAt: meta.lastModifiedAt,
    engineVersion: "v2",
  };
}

export function toProjectDetail(meta: LocalProjectMeta, origin?: string): VcaasProject {
  const base = buildOrigin(origin);
  const previewUrl = `${base}/api/local-preview/${encodeURIComponent(meta.projectId)}`;
  const liveUrl = `${base}/api/local-live/${encodeURIComponent(meta.projectId)}`;
  const hasFiles = listFilePaths(filesDir(meta.projectId)).length > 0;

  return {
    projectId: meta.projectId,
    label: meta.label,
    groupId: meta.groupId,
    description: meta.description,
    plan: "api",
    agentProcessStatus: meta.agentProcessStatus,
    agentServerStatus: "Active",
    createdAt: meta.createdAt,
    deployment: meta.deployment
      ? {
          status: meta.deployment.status,
          createdAt: meta.deployment.createdAt,
          versionId: meta.deployment.versionId,
        }
      : null,
    versionRecovery: null,
    importInProgress: null,
    secrets: meta.secrets.map(({ _id, secretName, environment }) => ({ _id, secretName, environment })),
    customDomain: null,
    developmentUrlFieldToUse: "temporalDevelopmentProjectUrl",
    temporalDevelopmentProjectUrl: hasFiles ? previewUrl : null,
    productionProjectUrl: liveUrl,
    totalCreditsSpent: 0,
    engineVersion: "v2",
    engineState: "ready",
    preview: {
      url: hasFiles ? previewUrl : undefined,
      temporalLinkUrl: hasFiles ? previewUrl : undefined,
      deployState: hasFiles ? "idle" : meta.agentProcessStatus === "init" ? "building" : "idle",
    },
    lifecycle: { state: "active", pausedAt: null, resumable: false },
    state: "active",
    pausedAt: null,
    resumable: false,
    lastDeployError: null,
    sandbox: { lastPromptAt: meta.lastModifiedAt },
    currentRun: meta.currentRun && meta.currentRun.state === "running"
      ? { runId: meta.currentRun.runId, status: meta.currentRun.state }
      : null,
    operations: [],
  };
}

function listFilePaths(root: string): string[] {
  if (!fs.existsSync(root)) return [];
  const results: string[] = [];
  function walk(current: string, prefix: string) {
    const items = fs.readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const item of items) {
      const rel = prefix ? `${prefix}/${item.name}` : item.name;
      const full = path.join(current, item.name);
      if (item.isDirectory()) {
        walk(full, rel);
      } else if (item.isFile()) {
        results.push(rel);
      }
    }
  }
  walk(root, "");
  return results;
}

export function readAllLiveFiles(projectId: string): Record<string, string> {
  const root = publishedDir(projectId);
  const out: Record<string, string> = {};
  for (const rel of listFilePaths(root)) {
    const buf = fs.readFileSync(path.join(root, rel));
    if (!buf.subarray(0, 8192).includes(0)) {
      out[rel] = buf.toString("utf8");
    }
  }
  return out;
}

export function readAllVersionSnapshots(projectId: string, maxVersions = 12): Record<string, Record<string, string>> {
  const meta = readProjectMeta(projectId);
  const out: Record<string, Record<string, string>> = {};
  const ids = (meta?.versions || []).slice(0, maxVersions).map((v) => v._id);
  for (const id of ids) {
    const snapDir = path.join(versionsDir(projectId), id);
    if (!fs.existsSync(snapDir)) continue;
    const files: Record<string, string> = {};
    for (const rel of listFilePaths(snapDir)) {
      const buf = fs.readFileSync(path.join(snapDir, rel));
      if (!buf.subarray(0, 8192).includes(0)) {
        files[rel] = buf.toString("utf8");
      }
    }
    out[id] = files;
  }
  return out;
}

export function readAllUploads(projectId: string): Record<string, { mimeType: string; dataBase64: string }> {
  const dir = uploadsDir(projectId);
  const out: Record<string, { mimeType: string; dataBase64: string }> = {};
  if (!fs.existsSync(dir)) return out;
  let totalBytes = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const full = path.join(dir, entry.name);
    const stat = fs.statSync(full);
    if (stat.size > 1_500_000 || totalBytes + stat.size > 6_000_000) continue;
    totalBytes += stat.size;
    out[entry.name] = {
      mimeType: mimeTypeForPath(entry.name),
      dataBase64: fs.readFileSync(full).toString("base64"),
    };
  }
  return out;
}

export function materializeSnapshotToDisk(
  projectId: string,
  snapshot: {
    metaJson?: Record<string, unknown> | null;
    filesJson?: Record<string, string> | null;
    liveFilesJson?: Record<string, string> | null;
    versionsJson?: Record<string, Record<string, string>> | null;
    uploadsJson?: Record<string, { mimeType: string; dataBase64: string }> | null;
    updatedAtIso: string;
  }
): void {
  const rootDir = projectDir(projectId);
  fs.mkdirSync(rootDir, { recursive: true });
  fs.mkdirSync(filesDir(projectId), { recursive: true });
  fs.mkdirSync(versionsDir(projectId), { recursive: true });
  fs.mkdirSync(uploadsDir(projectId), { recursive: true });

  if (snapshot.metaJson && typeof snapshot.metaJson === "object") {
    writeProjectMeta(snapshot.metaJson as unknown as LocalProjectMeta);
  }

  if (snapshot.filesJson && typeof snapshot.filesJson === "object") {
    const root = filesDir(projectId);
    const wanted = new Set<string>();
    for (const [relPath, content] of Object.entries(snapshot.filesJson)) {
      const safe = sanitizeGeneratedPath(relPath);
      if (!safe || typeof content !== "string") continue;
      wanted.add(safe);
      const full = path.join(root, safe);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content, "utf8");
    }
    for (const existingRel of listFilePaths(root)) {
      if (!wanted.has(existingRel)) {
        fs.rmSync(path.join(root, existingRel), { force: true });
      }
    }
  }

  if (snapshot.liveFilesJson && typeof snapshot.liveFilesJson === "object" && Object.keys(snapshot.liveFilesJson).length > 0) {
    const pub = publishedDir(projectId);
    fs.rmSync(pub, { recursive: true, force: true });
    fs.mkdirSync(pub, { recursive: true });
    for (const [relPath, content] of Object.entries(snapshot.liveFilesJson)) {
      const safe = sanitizeGeneratedPath(relPath);
      if (!safe || typeof content !== "string") continue;
      const full = path.join(pub, safe);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content, "utf8");
    }
  }

  if (snapshot.versionsJson && typeof snapshot.versionsJson === "object") {
    for (const [verId, verFiles] of Object.entries(snapshot.versionsJson)) {
      const safeVer = path.basename(verId);
      if (!safeVer || !verFiles || typeof verFiles !== "object") continue;
      const snapDir = path.join(versionsDir(projectId), safeVer);
      if (fs.existsSync(snapDir)) continue;
      fs.mkdirSync(snapDir, { recursive: true });
      for (const [relPath, content] of Object.entries(verFiles)) {
        const safe = sanitizeGeneratedPath(relPath);
        if (!safe || typeof content !== "string") continue;
        const full = path.join(snapDir, safe);
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, content, "utf8");
      }
    }
  }

  if (snapshot.uploadsJson && typeof snapshot.uploadsJson === "object") {
    const upDir = uploadsDir(projectId);
    for (const [fileNameId, rec] of Object.entries(snapshot.uploadsJson)) {
      const safe = path.basename(fileNameId);
      if (!safe || !rec?.dataBase64) continue;
      const full = path.join(upDir, safe);
      if (!fs.existsSync(full)) {
        fs.writeFileSync(full, Buffer.from(rec.dataBase64, "base64"));
      }
    }
  }

  setProjectSyncStamp(projectId, snapshot.updatedAtIso);
}

export function readAllProjectFiles(projectId: string): Record<string, string> {
  const root = filesDir(projectId);
  const out: Record<string, string> = {};
  for (const rel of listFilePaths(root)) {
    const buf = fs.readFileSync(path.join(root, rel));
    if (!buf.subarray(0, 8192).includes(0)) {
      out[rel] = buf.toString("utf8");
    }
  }
  return out;
}

export function getProjectFileTree(projectId: string, opts?: { path?: string; limit?: number; offset?: number }): FileTree {
  const root = filesDir(projectId);
  const allEntries: FileTreeEntry[] = [];

  function walk(current: string, prefix: string, depth: number) {
    if (!fs.existsSync(current)) return;
    const items = fs.readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const item of items) {
      const rel = prefix ? `${prefix}/${item.name}` : item.name;
      const full = path.join(current, item.name);
      if (item.isDirectory()) {
        allEntries.push({ path: rel, name: item.name, type: "folder", depth });
        walk(full, rel, depth + 1);
      } else if (item.isFile()) {
        const stat = fs.statSync(full);
        allEntries.push({ path: rel, name: item.name, type: "file", size: stat.size, depth });
      }
    }
  }

  walk(root, "", 0);

  const filterPrefix = opts?.path ? sanitizeGeneratedPath(opts.path) : null;
  const filtered = filterPrefix
    ? allEntries.filter((e) => e.path === filterPrefix || e.path.startsWith(`${filterPrefix}/`))
    : allEntries;

  const offset = Math.max(0, opts?.offset ?? 0);
  const limit = Math.max(1, Math.min(5000, opts?.limit ?? 1000));
  const paged = filtered.slice(offset, offset + limit);
  const meta = readProjectMeta(projectId);
  const latestSha = meta?.versions[0]?.commitSha ?? null;
  const filesCount = allEntries.filter((e) => e.type === "file").length;

  return {
    entries: paged,
    totalEntries: filtered.length,
    offset,
    limit,
    hasMore: offset + paged.length < filtered.length,
    commitSha: latestSha,
    filesCount,
  };
}

export function getProjectFileContent(projectId: string, relPath: string): FileContent | null {
  const safe = sanitizeGeneratedPath(relPath);
  if (!safe) return null;
  const full = path.join(filesDir(projectId), safe);
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) return null;

  const buf = fs.readFileSync(full);
  const isBinary = buf.subarray(0, 8192).includes(0);
  const meta = readProjectMeta(projectId);

  return {
    path: safe,
    name: path.basename(safe),
    size: buf.byteLength,
    encoding: isBinary ? "base64" : "utf8",
    content: isBinary ? buf.toString("base64") : buf.toString("utf8"),
    commitSha: meta?.versions[0]?.commitSha ?? null,
  };
}

export function applyGeneratedChanges(
  projectId: string,
  changes: { path: string; content: string }[],
  deletePaths: string[] = []
): LocalRunFileChange[] {
  const root = filesDir(projectId);
  fs.mkdirSync(root, { recursive: true });
  const summary: LocalRunFileChange[] = [];

  for (const item of changes) {
    const safe = sanitizeGeneratedPath(item.path);
    if (!safe) continue;
    const full = path.join(root, safe);
    const existed = fs.existsSync(full);
    const oldLines = existed ? fs.readFileSync(full, "utf8").split(/\r?\n/).length : 0;
    const newLines = item.content.split(/\r?\n/).length;

    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, item.content, "utf8");

    summary.push({
      path: safe,
      change: existed ? "edit" : "create",
      added: existed ? Math.max(0, newLines - oldLines) || newLines : newLines,
      removed: existed ? Math.max(0, oldLines - newLines) : 0,
    });
  }

  for (const delPath of deletePaths) {
    const safe = sanitizeGeneratedPath(delPath);
    if (!safe) continue;
    const full = path.join(root, safe);
    if (fs.existsSync(full) && fs.statSync(full).isFile()) {
      const oldLines = fs.readFileSync(full, "utf8").split(/\r?\n/).length;
      fs.unlinkSync(full);
      summary.push({ path: safe, change: "delete", added: 0, removed: oldLines });
    }
  }

  return summary;
}

export function writeSingleProjectFile(projectId: string, relPath: string, buffer: Buffer): {
  path: string;
  bytesWritten: number;
  created: boolean;
  commitSha: string;
  filesCount: number;
  rebuildRequired: boolean;
} {
  const safe = sanitizeGeneratedPath(relPath);
  if (!safe) throw new Error(`Invalid file path: ${relPath}`);

  const full = path.join(filesDir(projectId), safe);
  const created = !fs.existsSync(full);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, buffer);

  const version = snapshotProjectVersion(projectId, {
    name: `Edit ${safe}`,
    commitMessage: `Updated ${safe}`,
  });

  const meta = readProjectMeta(projectId);
  if (meta) {
    meta.lastModifiedAt = new Date().toISOString();
    writeProjectMeta(meta);
  }

  return {
    path: safe,
    bytesWritten: buffer.byteLength,
    created,
    commitSha: version.commitSha || version._id,
    filesCount: listFilePaths(filesDir(projectId)).length,
    rebuildRequired: true,
  };
}

function copyDirRecursive(src: string, dst: string): void {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dst, { recursive: true });
  for (const item of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, item.name);
    const d = path.join(dst, item.name);
    if (item.isDirectory()) copyDirRecursive(s, d);
    else if (item.isFile()) fs.copyFileSync(s, d);
  }
}

export function snapshotProjectVersion(
  projectId: string,
  info: { name: string; commitMessage?: string; prompt?: string }
): ProjectVersion {
  const meta = readProjectMeta(projectId);
  if (!meta) throw new Error(`Project ${projectId} not found`);

  const id = `ver_${crypto.randomBytes(6).toString("hex")}`;
  const commitSha = crypto.randomBytes(10).toString("hex");
  const snapDir = path.join(versionsDir(projectId), id);
  fs.mkdirSync(snapDir, { recursive: true });
  copyDirRecursive(filesDir(projectId), snapDir);

  const version: ProjectVersion = {
    _id: id,
    name: info.name,
    commitSha,
    commitMessage: info.commitMessage || info.name,
    prompt: info.prompt,
    createdAt: new Date().toISOString(),
  };

  meta.versions.unshift(version);
  meta.lastModifiedAt = version.createdAt;
  writeProjectMeta(meta);
  return version;
}

export function restoreProjectVersion(projectId: string, versionId: string): ProjectVersion {
  const meta = readProjectMeta(projectId);
  if (!meta) throw new Error("Project not found");
  const targetVersion = meta.versions.find((v) => v._id === versionId);
  if (!targetVersion) throw new Error("Version not found");

  const snapDir = path.join(versionsDir(projectId), versionId);
  if (!fs.existsSync(snapDir)) throw new Error("Version snapshot files are missing");

  const currentFiles = filesDir(projectId);
  fs.rmSync(currentFiles, { recursive: true, force: true });
  fs.mkdirSync(currentFiles, { recursive: true });
  copyDirRecursive(snapDir, currentFiles);

  return snapshotProjectVersion(projectId, {
    name: `Restored: ${targetVersion.name}`,
    commitMessage: `Restored to ${targetVersion.name}`,
  });
}

export function buildUnifiedDiffForFiles(
  beforeFiles: Record<string, string>,
  afterFiles: Record<string, string>
): string {
  const allPaths = Array.from(new Set([...Object.keys(beforeFiles), ...Object.keys(afterFiles)])).sort();
  const chunks: string[] = [];

  for (const filePath of allPaths) {
    const oldText = beforeFiles[filePath];
    const newText = afterFiles[filePath];
    if (oldText === newText) continue;

    const oldLines = oldText !== undefined ? oldText.split(/\r?\n/) : [];
    const newLines = newText !== undefined ? newText.split(/\r?\n/) : [];
    const headerOld = oldText !== undefined ? `a/${filePath}` : "/dev/null";
    const headerNew = newText !== undefined ? `b/${filePath}` : "/dev/null";

    chunks.push(`diff --git a/${filePath} b/${filePath}`);
    chunks.push(`--- ${headerOld}`);
    chunks.push(`+++ ${headerNew}`);
    chunks.push(`@@ -1,${oldLines.length} +1,${newLines.length} @@`);
    for (const line of oldLines) chunks.push(`-${line}`);
    for (const line of newLines) chunks.push(`+${line}`);
  }

  return chunks.join("\n");
}

export function getVersionDiffText(projectId: string, commitSha: string): string {
  const meta = readProjectMeta(projectId);
  if (!meta) return "";
  const idx = meta.versions.findIndex((v) => v.commitSha === commitSha || v._id === commitSha);
  if (idx === -1) return "";

  const currentSnap = path.join(versionsDir(projectId), meta.versions[idx]._id);
  const prevVersion = meta.versions[idx + 1];
  const prevSnap = prevVersion ? path.join(versionsDir(projectId), prevVersion._id) : null;

  const readSnap = (dir: string | null): Record<string, string> => {
    const res: Record<string, string> = {};
    if (!dir || !fs.existsSync(dir)) return res;
    for (const rel of listFilePaths(dir)) {
      const buf = fs.readFileSync(path.join(dir, rel));
      if (!buf.subarray(0, 8192).includes(0)) res[rel] = buf.toString("utf8");
    }
    return res;
  };

  return buildUnifiedDiffForFiles(readSnap(prevSnap), readSnap(currentSnap));
}

export function publishLocalProject(projectId: string): NonNullable<LocalProjectMeta["deployment"]> {
  const meta = readProjectMeta(projectId);
  if (!meta) throw new Error("Project not found");

  const pub = publishedDir(projectId);
  fs.rmSync(pub, { recursive: true, force: true });
  fs.mkdirSync(pub, { recursive: true });
  copyDirRecursive(filesDir(projectId), pub);

  const deployment = {
    status: "success" as const,
    createdAt: new Date().toISOString(),
    deploymentId: `dep_${crypto.randomBytes(5).toString("hex")}`,
    versionId: meta.versions[0]?._id,
  };
  meta.deployment = deployment;
  meta.lastModifiedAt = deployment.createdAt;
  writeProjectMeta(meta);
  appendProjectLog(projectId, `Published deployment ${deployment.deploymentId} to local live preview.`);
  return deployment;
}

export function saveUploadedFile(projectId: string, fileName: string, data: Buffer): { fileNameId: string; savedPath: string } {
  if (!readProjectMeta(projectId)) throw new Error("Project not found");
  const safeName = path.basename(fileName || "file").replace(/[^a-zA-Z0-9._-]/g, "_");
  const fileNameId = `${Date.now()}-${crypto.randomBytes(3).toString("hex")}-${safeName}`;
  const dir = uploadsDir(projectId);
  fs.mkdirSync(dir, { recursive: true });
  const savedPath = path.join(dir, fileNameId);
  fs.writeFileSync(savedPath, data);
  return { fileNameId, savedPath };
}

export function readUploadedAttachmentForAi(projectId: string, fileUrl: string): {
  mimeType: string;
  base64Data?: string;
  textSnippet?: string;
} | null {
  const marker = `/api/local-preview/${encodeURIComponent(projectId)}/__uploads/`;
  const rawIdx = fileUrl.indexOf(marker);
  const altMarker = `/api/local-preview/${projectId}/__uploads/`;
  const idx = rawIdx !== -1 ? rawIdx + marker.length : fileUrl.indexOf(altMarker) !== -1 ? fileUrl.indexOf(altMarker) + altMarker.length : -1;
  if (idx === -1) return null;

  const fileId = decodeURIComponent(fileUrl.slice(idx).split("?")[0]);
  const safe = sanitizeGeneratedPath(fileId);
  if (!safe || safe.includes("/")) return null;
  const full = path.join(uploadsDir(projectId), safe);
  if (!fs.existsSync(full)) return null;

  const buf = fs.readFileSync(full);
  const ext = path.extname(safe).toLowerCase();
  const mimeType = mimeTypeForPath(safe);
  if (mimeType.startsWith("image/") && ext !== ".svg") {
    return { mimeType, base64Data: buf.toString("base64") };
  }
  if (ext === ".svg" || ext === ".txt" || ext === ".md" || ext === ".json" || ext === ".csv") {
    return { mimeType, textSnippet: buf.toString("utf8").slice(0, 6000) };
  }
  return { mimeType };
}

export function buildSourceArchiveZip(projectId: string): { buffer: Uint8Array; filesCount: number; commitSha: string } | null {
  const meta = readProjectMeta(projectId);
  if (!meta) return null;

  const root = filesDir(projectId);
  const relPaths = listFilePaths(root);
  const entries: Record<string, Uint8Array> = {};
  for (const rel of relPaths) {
    entries[rel] = new Uint8Array(fs.readFileSync(path.join(root, rel)));
  }
  const archive = zipSync(entries);
  return {
    buffer: archive,
    filesCount: relPaths.length,
    commitSha: meta.versions[0]?.commitSha || "local",
  };
}

export function mimeTypeForPath(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case ".html":
    case ".htm":
      return "text/html; charset=utf-8";
    case ".css":
      return "text/css; charset=utf-8";
    case ".js":
    case ".mjs":
      return "application/javascript; charset=utf-8";
    case ".json":
      return "application/json; charset=utf-8";
    case ".svg":
      return "image/svg+xml";
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".gif":
      return "image/gif";
    case ".webp":
      return "image/webp";
    case ".ico":
      return "image/x-icon";
    case ".woff2":
      return "font/woff2";
    case ".txt":
    case ".md":
    case ".tsx":
    case ".jsx":
    case ".ts":
      return "text/plain; charset=utf-8";
    default:
      return "application/octet-stream";
  }
}

function buildReactPreviewHarness(rootDir: string, entryRelPath: string): Buffer {
  const code = fs.readFileSync(path.join(rootDir, entryRelPath), "utf8");
  const cssPath = ["styles.css", "src/styles.css", "src/index.css", "index.css"].find((p) =>
    fs.existsSync(path.join(rootDir, p))
  );
  const cssBlock = cssPath ? fs.readFileSync(path.join(rootDir, cssPath), "utf8") : "";
  const sanitizedCode = code
    .replace(/^\s*import\s+[^;]+;\s*$/gm, "")
    .replace(/export\s+default\s+function\s+/g, "function ")
    .replace(/export\s+default\s+/g, "const App = ");

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Preview</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <script crossorigin src="https://unpkg.com/react@18/umd/react.development.js"></script>
  <script crossorigin src="https://unpkg.com/react-dom@18/umd/react-dom.development.js"></script>
  <script src="https://unpkg.com/@babel/standalone/babel.min.js"></script>
  <style>${cssBlock}</style>
</head>
<body>
  <div id="root"></div>
  <script type="text/babel" data-presets="react,typescript">
    const { useState, useEffect, useMemo, useRef, useCallback } = React;
    ${sanitizedCode}
    const rootEl = document.getElementById("root");
    const Component = typeof App !== "undefined" ? App : () => React.createElement("div", null, "App component missing");
    ReactDOM.createRoot(rootEl).render(React.createElement(Component));
  </script>
</body>
</html>`;
  return Buffer.from(html, "utf8");
}

export function resolveLocalPreviewAsset(
  projectId: string,
  scope: "dev" | "live",
  subPathSegments: string[]
): { buffer: Buffer; contentType: string } | null {
  const meta = readProjectMeta(projectId);
  if (!meta) return null;

  if (subPathSegments[0] === "__uploads" && subPathSegments.length === 2) {
    const safeName = sanitizeGeneratedPath(subPathSegments[1]);
    if (!safeName || safeName.includes("/")) return null;
    const uploadPath = path.join(uploadsDir(projectId), safeName);
    if (!fs.existsSync(uploadPath) || !fs.statSync(uploadPath).isFile()) return null;
    return { buffer: fs.readFileSync(uploadPath), contentType: mimeTypeForPath(safeName) };
  }

  const root = scope === "live" ? publishedDir(projectId) : filesDir(projectId);
  if (!fs.existsSync(root)) return null;

  const cleanSegs = subPathSegments.filter(Boolean);
  const requestedRel = cleanSegs.length > 0 ? sanitizeGeneratedPath(cleanSegs.join("/")) : "index.html";
  if (!requestedRel) return null;

  const direct = path.join(root, requestedRel);
  if (fs.existsSync(direct) && fs.statSync(direct).isFile()) {
    return { buffer: fs.readFileSync(direct), contentType: mimeTypeForPath(requestedRel) };
  }

  const nestedIndex = path.join(root, requestedRel, "index.html");
  if (fs.existsSync(nestedIndex) && fs.statSync(nestedIndex).isFile()) {
    return { buffer: fs.readFileSync(nestedIndex), contentType: "text/html; charset=utf-8" };
  }

  // SPA fallback to root index.html (or synthesized React harness) when navigating routes or opening /
  if (requestedRel === "index.html" || !path.extname(requestedRel)) {
    const rootIndex = path.join(root, "index.html");
    if (fs.existsSync(rootIndex) && fs.statSync(rootIndex).isFile()) {
      return { buffer: fs.readFileSync(rootIndex), contentType: "text/html; charset=utf-8" };
    }

    const reactEntry = ["src/App.tsx", "src/App.jsx", "App.tsx", "App.jsx"].find((p) =>
      fs.existsSync(path.join(root, p))
    );
    if (reactEntry) {
      return { buffer: buildReactPreviewHarness(root, reactEntry), contentType: "text/html; charset=utf-8" };
    }
  }

  return null;
}
