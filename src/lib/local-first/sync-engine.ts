export interface SyncDelta {
  changedFiles: string[];
  deletedFiles: string[];
}

export function computeSyncDelta(
  previous: Record<string, string>,
  current: Record<string, string>
): SyncDelta {
  const changedFiles: string[] = [];
  const deletedFiles: string[] = [];

  for (const [path, content] of Object.entries(current)) {
    if (previous[path] !== content) changedFiles.push(path);
  }
  for (const path of Object.keys(previous)) {
    if (!Object.prototype.hasOwnProperty.call(current, path)) {
      deletedFiles.push(path);
    }
  }

  return { changedFiles: changedFiles.sort(), deletedFiles: deletedFiles.sort() };
}
