import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb, isDatabaseConfigured } from "@/db";
import { ensureEnterpriseSchema } from "@/db/ensure-enterprise";
import { localProjectSnapshots, userProjects } from "@/db/schema";
import {
  getProjectSyncStamp,
  isValidLocalProjectId,
  listLocalProjects,
  materializeSnapshotToDisk,
  readAllLiveFiles,
  readAllProjectFiles,
  readAllUploads,
  readAllVersionSnapshots,
  readProjectMeta,
  setProjectSyncStamp,
  writeProjectMeta,
  type LocalProjectMeta,
} from "@/lib/local-ai/store";

const ACTIVE_RUNS_GLOBAL_KEY = "__creable_local_ai_controllers__";

function hasActiveLocalController(projectId: string): boolean {
  const g = globalThis as unknown as Record<string, Map<string, AbortController> | undefined>;
  return Boolean(g[ACTIVE_RUNS_GLOBAL_KEY]?.has(projectId));
}

export async function syncLocalProjectToDb(projectId: string, scope: "dev" | "live" = "dev"): Promise<void> {
  if (!isDatabaseConfigured()) return;
  try {
    await ensureEnterpriseSchema();
    const meta = readProjectMeta(projectId);
    const files = readAllProjectFiles(projectId);
    const liveFiles = scope === "live" || meta?.deployment?.status === "success" ? readAllLiveFiles(projectId) : null;
    const versions = readAllVersionSnapshots(projectId);
    const uploads = readAllUploads(projectId);
    const now = new Date();

    const db = getDb();
    const metaPayload = meta ? (meta as unknown as Record<string, unknown>) : null;

    if (liveFiles && Object.keys(liveFiles).length > 0) {
      await db
        .insert(localProjectSnapshots)
        .values({
          projectId,
          filesJson: files,
          liveFilesJson: liveFiles,
          metaJson: metaPayload,
          versionsJson: versions,
          uploadsJson: uploads,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: localProjectSnapshots.projectId,
          set: {
            filesJson: files,
            liveFilesJson: liveFiles,
            metaJson: metaPayload,
            versionsJson: versions,
            uploadsJson: uploads,
            updatedAt: now,
          },
        });
    } else {
      await db
        .insert(localProjectSnapshots)
        .values({
          projectId,
          filesJson: files,
          metaJson: metaPayload,
          versionsJson: versions,
          uploadsJson: uploads,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: localProjectSnapshots.projectId,
          set: {
            filesJson: files,
            metaJson: metaPayload,
            versionsJson: versions,
            uploadsJson: uploads,
            updatedAt: now,
          },
        });
    }

    setProjectSyncStamp(projectId, now.toISOString());
  } catch (err) {
    console.warn("[local-ai] Failed to sync project snapshot to DB:", err);
  }
}

export async function hydrateLocalProjectFromDb(
  projectId: string,
  scope: "dev" | "live" = "dev"
): Promise<LocalProjectMeta | null> {
  if (!isValidLocalProjectId(projectId)) return null;

  // This container owns an active in-memory executeRun for this project — do not overwrite live writes from DB.
  if (hasActiveLocalController(projectId)) {
    return readProjectMeta(projectId);
  }

  if (!isDatabaseConfigured()) {
    return readProjectMeta(projectId);
  }

  try {
    await ensureEnterpriseSchema();
    const db = getDb();
    const [row] = await db
      .select()
      .from(localProjectSnapshots)
      .where(eq(localProjectSnapshots.projectId, projectId))
      .limit(1);

    if (!row) {
      const localExisting = readProjectMeta(projectId);
      if (localExisting) return localExisting;

      // Recover gracefully if project was registered in user_projects before snapshot synced
      const [ownedRow] = await db
        .select({
          vcaasProjectId: userProjects.vcaasProjectId,
          title: userProjects.title,
          description: userProjects.description,
          createdAt: userProjects.createdAt,
        })
        .from(userProjects)
        .where(eq(userProjects.vcaasProjectId, projectId))
        .limit(1);

      if (!ownedRow) return null;

      const recoveredAt = new Date().toISOString();
      const promptDesc = ownedRow.description?.trim() || "";
      const recoveredMeta: LocalProjectMeta = {
        projectId,
        label: ownedRow.title?.trim() || undefined,
        description: promptDesc,
        createdAt: ownedRow.createdAt.toISOString(),
        lastModifiedAt: recoveredAt,
        agentProcessStatus: "idle",
        contextClearPending: false,
        secrets: [],
        conversation: promptDesc
          ? [
              {
                id: `msg_${crypto.randomBytes(6).toString("hex")}`,
                author: "user",
                message: promptDesc,
                messageType: "regular",
                createdAt: ownedRow.createdAt.toISOString(),
              },
              {
                id: `msg_${crypto.randomBytes(6).toString("hex")}`,
                author: "agent",
                message:
                  "Previous build state was interrupted before saving files to storage. Send any prompt below to generate your app now.",
                messageType: "regular",
                createdAt: recoveredAt,
              },
            ]
          : [],
        realtimeConversation: [],
        currentRun: null,
        versions: [],
        deployment: null,
        rebuild: { status: "idle" },
        logs: [`[${recoveredAt}] Recovered project ${projectId} from database registry.`],
      };

      materializeSnapshotToDisk(projectId, {
        metaJson: recoveredMeta as unknown as Record<string, unknown>,
        filesJson: {},
        updatedAtIso: recoveredAt,
      });
      await syncLocalProjectToDb(projectId, "dev");
      return recoveredMeta;
    }

    const dbUpdatedIso = row.updatedAt.toISOString();
    const localStamp = getProjectSyncStamp(projectId);
    const localMeta = readProjectMeta(projectId);
    const localFiles = readAllProjectFiles(projectId);
    const localLive = scope === "live" ? readAllLiveFiles(projectId) : null;

    const dbHasNewerState = !localStamp || Date.parse(dbUpdatedIso) > Date.parse(localStamp);
    const missingLocalFiles =
      scope === "dev" &&
      Object.keys(row.filesJson || {}).length > 0 &&
      Object.keys(localFiles).length === 0;
    const missingLiveFiles =
      scope === "live" &&
      Object.keys(row.liveFilesJson || {}).length > 0 &&
      Object.keys(localLive || {}).length === 0;

    if (!localMeta || dbHasNewerState || missingLocalFiles || missingLiveFiles) {
      materializeSnapshotToDisk(projectId, {
        metaJson: row.metaJson,
        filesJson: row.filesJson,
        liveFilesJson: row.liveFilesJson,
        versionsJson: row.versionsJson,
        uploadsJson: row.uploadsJson,
        updatedAtIso: dbUpdatedIso,
      });
    }

    const hydratedMeta = readProjectMeta(projectId);
    if (!hydratedMeta && row.filesJson) {
      const nowIso = new Date().toISOString();
      const syntheticMeta: LocalProjectMeta = {
        projectId,
        description: "",
        createdAt: dbUpdatedIso,
        lastModifiedAt: dbUpdatedIso,
        agentProcessStatus: Object.keys(row.filesJson).length > 0 ? "done" : "idle",
        contextClearPending: false,
        secrets: [],
        conversation: [],
        realtimeConversation: [],
        currentRun: null,
        versions: [],
        deployment: row.liveFilesJson ? { status: "success", createdAt: dbUpdatedIso, deploymentId: `dep_${projectId}` } : null,
        rebuild: { status: "idle" },
        logs: [`[${nowIso}] Hydrated files snapshot.`],
      };
      writeProjectMeta(syntheticMeta);
      return syntheticMeta;
    }

    return hydratedMeta;
  } catch (err) {
    console.warn("[local-ai] Failed to hydrate project snapshot from DB:", err);
    return readProjectMeta(projectId);
  }
}

export async function listLocalProjectsWithDb(): Promise<LocalProjectMeta[]> {
  const byId = new Map<string, LocalProjectMeta>();
  for (const m of listLocalProjects()) {
    byId.set(m.projectId, m);
  }

  if (!isDatabaseConfigured()) {
    return Array.from(byId.values());
  }

  try {
    await ensureEnterpriseSchema();
    const rows = await getDb().select().from(localProjectSnapshots);
    for (const row of rows) {
      if (!isValidLocalProjectId(row.projectId)) continue;
      if (row.metaJson && typeof row.metaJson === "object") {
        const dbMeta = row.metaJson as unknown as LocalProjectMeta;
        const diskMeta = byId.get(row.projectId);
        if (!diskMeta || Date.parse(row.updatedAt.toISOString()) >= Date.parse(diskMeta.lastModifiedAt || "")) {
          byId.set(row.projectId, dbMeta);
        }
      } else if (!byId.has(row.projectId)) {
        const ts = row.updatedAt.toISOString();
        byId.set(row.projectId, {
          projectId: row.projectId,
          description: "",
          createdAt: ts,
          lastModifiedAt: ts,
          agentProcessStatus: Object.keys(row.filesJson || {}).length > 0 ? "done" : "idle",
          contextClearPending: false,
          secrets: [],
          conversation: [],
          realtimeConversation: [],
          currentRun: null,
          versions: [],
          deployment: row.liveFilesJson ? { status: "success", createdAt: ts, deploymentId: `dep_${row.projectId}` } : null,
          rebuild: { status: "idle" },
          logs: [],
        });
      }
    }
  } catch (err) {
    console.warn("[local-ai] Failed to list DB snapshots:", err);
  }

  return Array.from(byId.values());
}

export async function deleteLocalProjectFromDb(projectId: string): Promise<void> {
  if (!isDatabaseConfigured()) return;
  try {
    await getDb().delete(localProjectSnapshots).where(eq(localProjectSnapshots.projectId, projectId));
  } catch {
    // ignore
  }
}
