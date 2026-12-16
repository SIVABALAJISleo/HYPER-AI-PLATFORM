export interface AgentOutputValidationResult {
  valid: boolean;
  errors: string[];
  sanitizedFiles: Record<string, string>;
}

export function validateAgentOutput(
  files: Record<string, unknown> | null | undefined
): AgentOutputValidationResult {
  const errors: string[] = [];
  const sanitizedFiles: Record<string, string> = {};

  if (!files || typeof files !== "object" || Array.isArray(files)) {
    return { valid: false, errors: ["Agent output must be a non-null file map object."], sanitizedFiles };
  }

  const entries = Object.entries(files);
  if (entries.length === 0) {
    return { valid: false, errors: ["Agent output contained zero files."], sanitizedFiles };
  }

  for (const [rawPath, content] of entries) {
    const cleanPath = rawPath.replace(/\\/g, "/").replace(/^\/+/, "");
    if (!cleanPath || cleanPath.includes("..") || cleanPath.startsWith("/")) {
      errors.push(`Invalid file path: "${rawPath}"`);
      continue;
    }
    if (typeof content !== "string") {
      errors.push(`File "${cleanPath}" content must be a string.`);
      continue;
    }
    sanitizedFiles[cleanPath] = content;
  }

  return {
    valid: errors.length === 0 && Object.keys(sanitizedFiles).length > 0,
    errors,
    sanitizedFiles,
  };
}
