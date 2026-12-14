"use client";

export interface ProjectArchive {
  /** Every file path in the project, as the tree would report them. */
  paths: string[];
  /** Optional decoded text files cached by path for static inspection / diffs. */
  files?: Record<string, string>;
  sha?: string;
}

const ARCHIVE_CACHE = new Map<string, ProjectArchive>();

/** Returns the cached project archive snapshot if populated in memory during this session. */
export function peekArchive(projectId: string): ProjectArchive | null {
  return ARCHIVE_CACHE.get(projectId) ?? null;
}

/** Populates the in-memory project archive cache for faster path picker and security checks. */
export function rememberArchive(projectId: string, archive: ProjectArchive): void {
  if (ARCHIVE_CACHE.size > 40) {
    const oldest = ARCHIVE_CACHE.keys().next().value;
    if (oldest !== undefined) ARCHIVE_CACHE.delete(oldest);
  }
  ARCHIVE_CACHE.set(projectId, archive);
}
