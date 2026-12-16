export interface LocalProjectSnapshot {
  projectId: string;
  files: Record<string, string>;
  updatedAt: string;
  version: number;
}

const memoryFallback = new Map<string, LocalProjectSnapshot>();

export async function saveLocalProjectSnapshot(
  snapshot: LocalProjectSnapshot
): Promise<void> {
  memoryFallback.set(snapshot.projectId, snapshot);
  if (typeof indexedDB === "undefined") return;

  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.open("hyper-workspace-v1", 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains("projects")) {
        req.result.createObjectStore("projects", { keyPath: "projectId" });
      }
    };
    req.onsuccess = () => {
      const tx = req.result.transaction("projects", "readwrite");
      tx.objectStore("projects").put(snapshot);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function loadLocalProjectSnapshot(
  projectId: string
): Promise<LocalProjectSnapshot | null> {
  if (typeof indexedDB === "undefined") {
    return memoryFallback.get(projectId) || null;
  }

  return new Promise<LocalProjectSnapshot | null>((resolve, reject) => {
    const req = indexedDB.open("hyper-workspace-v1", 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains("projects")) {
        req.result.createObjectStore("projects", { keyPath: "projectId" });
      }
    };
    req.onsuccess = () => {
      const tx = req.result.transaction("projects", "readonly");
      const getReq = tx.objectStore("projects").get(projectId);
      getReq.onsuccess = () =>
        resolve((getReq.result as LocalProjectSnapshot | undefined) || null);
      getReq.onerror = () => reject(getReq.error);
    };
    req.onerror = () => reject(req.error);
  });
}
