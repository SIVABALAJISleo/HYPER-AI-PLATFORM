export interface PatchHunk {
  search: string;
  replace: string;
}

export interface PatchResult {
  ok: boolean;
  content: string;
  appliedHunks: number;
  failedHunks: number;
}

export function applySearchReplacePatch(
  original: string,
  hunks: PatchHunk[]
): PatchResult {
  let current = original;
  let appliedHunks = 0;
  let failedHunks = 0;

  for (const hunk of hunks) {
    const idx = current.indexOf(hunk.search);
    if (idx === -1) {
      failedHunks += 1;
      continue;
    }
    current =
      current.slice(0, idx) +
      hunk.replace +
      current.slice(idx + hunk.search.length);
    appliedHunks += 1;
  }

  return {
    ok: failedHunks === 0,
    content: current,
    appliedHunks,
    failedHunks,
  };
}
