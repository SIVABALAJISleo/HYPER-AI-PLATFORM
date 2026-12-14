export type SecuritySeverity = "critical" | "warning" | "info";

export interface SecurityFinding {
  id: string;
  severity: SecuritySeverity;
  rule:
    | "hardcoded-secret"
    | "public-sensitive-env"
    | "unauthenticated-api-mutation"
    | "raw-sql-interpolation"
    | "xss-sink"
    | "missing-secret";
  title: string;
  description: string;
  file: string;
  line: number;
  snippet: string;
}

export interface SecurityScanReport {
  projectId: string;
  scannedFiles: number;
  criticalCount: number;
  warningCount: number;
  infoCount: number;
  score: number;
  findings: SecurityFinding[];
  scannedAt: string;
}

const SCANNABLE_EXT = /\.(?:ts|tsx|js|jsx|mjs|cjs|html|htm|json|sql|env)$/i;

const BUILTIN_ENV_VARS = new Set([
  "NODE_ENV",
  "PORT",
  "PWD",
  "HOME",
  "TZ",
  "VERCEL",
  "VERCEL_ENV",
  "VERCEL_URL",
  "VERCEL_REGION",
  "NEXT_RUNTIME",
  "NEXT_PHASE",
  "NEXT_PUBLIC_APP_URL",
]);

const HARDCODED_SECRET_PATTERNS: { name: string; regex: RegExp }[] = [
  { name: "Stripe Secret Key", regex: /\b(?:sk_live|rk_live)_[A-Za-z0-9]{16,}\b/ },
  { name: "GitHub Personal Token", regex: /\b(?:ghp|gho|ghu|ghs)_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b/ },
  { name: "Google / Gemini API Key", regex: /\bAIza[0-9A-Za-z\-_]{24,}\b/ },
  { name: "OpenAI / Anthropic Key", regex: /\b(?:sk-proj|sk-ant)-[A-Za-z0-9\-_]{20,}\b/ },
  { name: "Totalum API Key", regex: /\btlm_sk_[A-Za-z0-9_\-=]{16,}\b/ },
  { name: "Slack Token", regex: /\bxox[baprs]-[A-Za-z0-9\-]{10,}\b/ },
  { name: "Private Key Block", regex: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/ },
];

const PUBLIC_SENSITIVE_ENV_REGEX =
  /\b(NEXT_PUBLIC_[A-Z0-9_]*(?:SECRET|KEY|TOKEN|PASSWORD|PASS|PRIVATE|DATABASE_URL|SERVICE_ROLE|CREDENTIAL)[A-Z0-9_]*)\b/g;

const RAW_SQL_REGEX =
  /(?:sql\.raw\s*\(|(?:sql|`)\s*[^`]*?(?:SELECT|INSERT|UPDATE|DELETE|DROP|ALTER)\b[^`]*\$\{)|(?:\.(?:query|execute)\s*\(\s*(?:`[^`]*\$\{|['"][^'"]*['"]\s*\+))/i;

const XSS_SINK_REGEX = /(?:dangerouslySetInnerHTML\b|\.innerHTML\s*=|\beval\s*\(|\bnew\s+Function\s*\()/;

function lineAtIndex(content: string, index: number): { line: number; snippet: string } {
  const upTo = content.slice(0, index);
  const lines = upTo.split("\n");
  const lineNum = lines.length;
  const fullLines = content.split("\n");
  const snippet = (fullLines[lineNum - 1] || "").trim().slice(0, 140);
  return { line: lineNum, snippet };
}

export function buildSecurityFixPrompt(finding: SecurityFinding): string {
  return [
    `Fix the following ${finding.severity.toUpperCase()} security finding in \`${finding.file}\` (line ${finding.line}):`,
    ``,
    `Rule: ${finding.rule} — ${finding.title}`,
    `Details: ${finding.description}`,
    finding.snippet ? `Code:\n\`\`\`\n${finding.snippet}\n\`\`\`` : "",
    ``,
    `Refactor the code cleanly to eliminate this security risk without breaking functionality.`,
  ]
    .filter(Boolean)
    .join("\n");
}

export function scanProjectSecurity(
  projectId: string,
  files: Record<string, string>,
  configuredSecretNames: string[] = []
): SecurityScanReport {
  const configuredSet = new Set(configuredSecretNames.map((s) => s.trim()).filter(Boolean));
  const findings: SecurityFinding[] = [];
  let scannedFiles = 0;

  const push = (item: Omit<SecurityFinding, "id">) => {
    findings.push({
      ...item,
      id: `${item.rule}:${item.file}:${item.line}:${findings.length}`,
    });
  };

  for (const [filePath, rawContent] of Object.entries(files).sort(([a], [b]) => a.localeCompare(b))) {
    if (!SCANNABLE_EXT.test(filePath)) continue;
    if (filePath.includes("node_modules/") || filePath.startsWith(".next/")) continue;
    scannedFiles += 1;
    const content = typeof rawContent === "string" ? rawContent : "";
    if (!content) continue;

    // 1) Hardcoded secrets
    for (const pat of HARDCODED_SECRET_PATTERNS) {
      const m = pat.regex.exec(content);
      if (m) {
        const loc = lineAtIndex(content, m.index);
        push({
          severity: "critical",
          rule: "hardcoded-secret",
          title: `Hardcoded ${pat.name} detected`,
          description: "Move secret keys into Workspace Secrets / environment variables instead of hardcoding them in source files.",
          file: filePath,
          line: loc.line,
          snippet: loc.snippet.replace(m[0], `${m[0].slice(0, 6)}…REDACTED`),
        });
      }
    }

    // 2) Sensitive NEXT_PUBLIC_ variables
    PUBLIC_SENSITIVE_ENV_REGEX.lastIndex = 0;
    const seenPub = new Set<string>();
    let pubMatch: RegExpExecArray | null;
    while ((pubMatch = PUBLIC_SENSITIVE_ENV_REGEX.exec(content)) !== null) {
      const varName = pubMatch[1];
      if (seenPub.has(varName)) continue;
      seenPub.add(varName);
      const loc = lineAtIndex(content, pubMatch.index);
      push({
        severity: "critical",
        rule: "public-sensitive-env",
        title: `Sensitive env var exposed to browser: ${varName}`,
        description: "Variables prefixed with NEXT_PUBLIC_ are inlined into client bundles. Remove the prefix and access it only in server routes.",
        file: filePath,
        line: loc.line,
        snippet: loc.snippet,
      });
    }

    // 3) API mutation routes missing auth/session checks
    const isApiRoute = /(?:^|\/)api\/.*route\.(?:ts|js)$|(?:^|\/)api\/[^/]+\.(?:ts|js)$/i.test(filePath);
    if (isApiRoute) {
      const mutMatch = /export\s+(?:async\s+)?function\s+(POST|PUT|PATCH|DELETE)\b/.exec(content);
      if (mutMatch) {
        const hasAuthCheck =
          /\b(?:getSession|resolveVcaasContext|auth|authorization|x-api-key|verifyToken|session|currentUser|cookies\s*\()\b/i.test(
            content
          );
        if (!hasAuthCheck) {
          const loc = lineAtIndex(content, mutMatch.index);
          push({
            severity: "warning",
            rule: "unauthenticated-api-mutation",
            title: `${mutMatch[1]} handler lacks visible session/auth check`,
            description: "Ensure write/mutation API routes verify an authenticated session or authorization token before modifying data.",
            file: filePath,
            line: loc.line,
            snippet: loc.snippet,
          });
        }
      }
    }

    // 4) Raw SQL interpolation
    const sqlLines = content.split("\n");
    for (let i = 0; i < sqlLines.length; i++) {
      if (RAW_SQL_REGEX.test(sqlLines[i])) {
        push({
          severity: "critical",
          rule: "raw-sql-interpolation",
          title: "Potential raw SQL string interpolation",
          description: "Use parameterized queries or Drizzle query builders instead of interpolating variables directly into SQL strings.",
          file: filePath,
          line: i + 1,
          snippet: sqlLines[i].trim().slice(0, 140),
        });
        break;
      }
    }

    // 5) XSS sinks
    const xssLines = content.split("\n");
    for (let i = 0; i < xssLines.length; i++) {
      if (XSS_SINK_REGEX.test(xssLines[i])) {
        push({
          severity: "warning",
          rule: "xss-sink",
          title: "Unsafe DOM injection or dynamic code execution",
          description: "Avoid dangerouslySetInnerHTML, raw innerHTML assignment, eval, or new Function unless input is strictly sanitized.",
          file: filePath,
          line: i + 1,
          snippet: xssLines[i].trim().slice(0, 140),
        });
        break;
      }
    }

    // 6) process.env.<VAR> keys missing from project secrets
    const envRegex = /\bprocess\.env\.([A-Z][A-Z0-9_]*)\b/g;
    const seenMissing = new Set<string>();
    let envMatch: RegExpExecArray | null;
    while ((envMatch = envRegex.exec(content)) !== null) {
      const envName = envMatch[1];
      if (
        envName.startsWith("NEXT_PUBLIC_") ||
        BUILTIN_ENV_VARS.has(envName) ||
        configuredSet.has(envName) ||
        seenMissing.has(envName)
      ) {
        continue;
      }
      seenMissing.add(envName);
      const loc = lineAtIndex(content, envMatch.index);
      push({
        severity: "warning",
        rule: "missing-secret",
        title: `Missing secret in project config: ${envName}`,
        description: `Code references process.env.${envName}, which is not configured in Workspace Secrets yet.`,
        file: filePath,
        line: loc.line,
        snippet: loc.snippet,
      });
    }
  }

  findings.sort((a, b) => {
    const rank = { critical: 0, warning: 1, info: 2 };
    return rank[a.severity] - rank[b.severity];
  });

  const criticalCount = findings.filter((f) => f.severity === "critical").length;
  const warningCount = findings.filter((f) => f.severity === "warning").length;
  const infoCount = findings.filter((f) => f.severity === "info").length;
  const score = Math.max(0, 100 - criticalCount * 25 - warningCount * 8 - infoCount * 2);

  return {
    projectId,
    scannedFiles,
    criticalCount,
    warningCount,
    infoCount,
    score,
    findings,
    scannedAt: new Date().toISOString(),
  };
}
