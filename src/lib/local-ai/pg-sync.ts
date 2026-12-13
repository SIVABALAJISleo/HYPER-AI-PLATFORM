import { eq } from "drizzle-orm";
import { getDb, isDatabaseConfigured } from "@/db";
import { localProjectSnapshots } from "@/db/schema";
import {
  applyGeneratedChanges,
  readAllProjectFiles,
  resolveLocalPreviewAsset,
} from "@/lib/local-ai/store";

export async function syncLocalProjectToDb(projectId: string, scope: "dev" | "live" = "dev"): Promise<void> {
  if (!isDatabaseConfigured()) return;
  try {
    const files = readAllProjectFiles(projectId);
    const db = getDb();
    if (scope === "live") {
      await db
        .insert(localProjectSnapshots)
        .values({ projectId, filesJson: files, liveFilesJson: files, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: localProjectSnapshots.projectId,
          set: { liveFilesJson: files, updatedAt: new Date() },
        });
    } else {
      await db
        .insert(localProjectSnapshots)
        .values({ projectId, filesJson: files, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: localProjectSnapshots.projectId,
          set: { filesJson: files, updatedAt: new Date() },
        });
    }
  } catch (err) {
    console.warn("[local-ai] Failed to sync project snapshot to DB:", err);
  }
}

export async function hydrateLocalProjectFromDb(projectId: string, scope: "dev" | "live" = "dev"): Promise<void> {
  if (!isDatabaseConfigured()) return;
  // Fast path: if index.html (or requested asset) already exists on this instance's /tmp, skip DB read.
  if (resolveLocalPreviewAsset(projectId, scope, [])) return;

  try {
    const db = getDb();
    const [row] = await db
      .select()
      .from(localProjectSnapshots)
      .where(eq(localProjectSnapshots.projectId, projectId))
      .limit(1);

    if (!row) return;
    const files = scope === "live" ? row.liveFilesJson : row.filesJson;
    if (!files || Object.keys(files).length === 0) return;

    const changes = Object.entries(files).map(([filePath, content]) => ({ path: filePath, content }));
    applyGeneratedChanges(projectId, changes, []);
  } catch (err) {
    console.warn("[local-ai] Failed to hydrate project snapshot from DB:", err);
  }
}
