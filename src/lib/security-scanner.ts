export type SecuritySeverity = "critical" | "warning" | "info";

export type SecurityRuleId =
  | "hardcoded-secret"
  | "public-sensitive-env"
  | "unauthenticated-api-mutation"
  | "raw-sql-interpolation"
  | "xss-sink"
  | "missing-secret"
  | "enterprise-pii-exposure"
  | "ai-pentest-vector";

export interface SecurityMemoryRule {
  id?: string;
  rule: string;
  filePattern: string;
  status: string;
  note?: string;
}

export interface SecurityScanOptions {
  includePii?: boolean;
  deepPentest?: boolean;
  memories?: SecurityMemoryRule[];
}

export interface SecurityFinding {
  id: string;
  severity: SecuritySeverity;
  rule: SecurityRuleId;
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
  piiCount: number;
  suppressedCount: number;
  reviewPriority: "critical" | "high" | "standard" | "low";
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

const PII_LOGGING_OR_EXPOSURE_REGEX =
  /\b(?:console\.(?:log|info|warn|error)|JSON\.stringify)\s*\([^)]*\b(?:ssn|socialSecurity|passportNumber|taxId|creditCard|cardNumber|cvv|dateOfBirth|dob)\b/i;
const RAW_PII_LITERAL_REGEX = /\b\d{3}-\d{2}-\d{4}\b/;
const SSRF_FETCH_REGEX = /\bfetch\s*\(\s*(?:req\.nextUrl|searchParams\.get|body\.|url\b)/i;
const OPEN_REDIRECT_REGEX = /NextResponse\.redirect\s*\(\s*(?:new\s+URL\s*\(\s*)?(?:req\.nextUrl\.searchParams|searchParams\.get|redirectUrl|nextUrl)/i;
const PATH_TRAVERSAL_REGEX = /(?:readFile|readFileSync|writeFile|writeFileSync|createReadStream)\s*\(\s*path\.(?:join|resolve)\s*\([^)]*(?:params|query|body|req)/i;
const WEAK_HASH_REGEX = /createHash\s*\(\s*['"](?:md5|sha1)['"]\s*\)/i;

function matchesFilePattern(filePath: string, pattern: string): boolean {
  const clean = pattern.trim();
  if (!clean || clean === "*") return true;
  if (clean.endsWith("*")) return filePath.startsWith(clean.slice(0, -1));
  return filePath === clean || filePath.includes(clean);
}

export function scanProjectSecurity(
  projectId: string,
  files: Record<string, string>,
  configuredSecretNames: string[] = [],
  options: SecurityScanOptions = {}
): SecurityScanReport {
  const configuredSet = new Set(configuredSecretNames.map((s) => s.trim()).filter(Boolean));
  const memories = options.memories ?? [];
  const findings: SecurityFinding[] = [];
  let scannedFiles = 0;
  let suppressedCount = 0;

  const isSuppressed = (rule: string, file: string) =>
    memories.some(
      (m) =>
        (m.status === "accepted-risk" || m.status === "remediated") &&
        (m.rule === rule || m.rule === "*") &&
        matchesFilePattern(file, m.filePattern)
    );

  const push = (item: Omit<SecurityFinding, "id">) => {
    if (isSuppressed(item.rule, item.file)) {
      suppressedCount += 1;
      return;
    }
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

    // 7) Enterprise PII scanning (optional / Enterprise sweep mode)
    if (options.includePii) {
      const lines = content.split("\n");
      for (let i = 0; i < lines.length; i++) {
        if (PII_LOGGING_OR_EXPOSURE_REGEX.test(lines[i]) || RAW_PII_LITERAL_REGEX.test(lines[i])) {
          push({
            severity: "warning",
            rule: "enterprise-pii-exposure",
            title: "Potential unredacted PII logging or exposure",
            description: "Avoid logging or serializing raw SSN, card numbers, passport IDs, or DOB fields directly.",
            file: filePath,
            line: i + 1,
            snippet: lines[i].trim().slice(0, 140),
          });
          break;
        }
      }
    }

    // 8) Deep attack-surface / AI penetration-test static vectors
    if (options.deepPentest) {
      const lines = content.split("\n");
      for (let i = 0; i < lines.length; i++) {
        const lineText = lines[i];
        if (SSRF_FETCH_REGEX.test(lineText)) {
          push({
            severity: "critical",
            rule: "ai-pentest-vector",
            title: "Potential SSRF: unvalidated dynamic fetch URL",
            description: "Validate external URLs with an allowlist & private-IP rejection guard before server-side fetch().",
            file: filePath,
            line: i + 1,
            snippet: lineText.trim().slice(0, 140),
          });
        } else if (OPEN_REDIRECT_REGEX.test(lineText)) {
          push({
            severity: "warning",
            rule: "ai-pentest-vector",
            title: "Potential Open Redirect from request query parameter",
            description: "Constrain redirect targets to relative same-origin paths or explicit allowlists.",
            file: filePath,
            line: i + 1,
            snippet: lineText.trim().slice(0, 140),
          });
        } else if (PATH_TRAVERSAL_REGEX.test(lineText)) {
          push({
            severity: "critical",
            rule: "ai-pentest-vector",
            title: "Potential Path Traversal in filesystem read/write",
            description: "Sanitize user-supplied paths and verify resolved path starts within the safe base directory.",
            file: filePath,
            line: i + 1,
            snippet: lineText.trim().slice(0, 140),
          });
        } else if (WEAK_HASH_REGEX.test(lineText)) {
          push({
            severity: "warning",
            rule: "ai-pentest-vector",
            title: "Weak cryptographic hash algorithm (MD5/SHA-1)",
            description: "Use SHA-256/HMAC or scrypt/argon2 instead of MD5/SHA-1 for security-sensitive hashes.",
            file: filePath,
            line: i + 1,
            snippet: lineText.trim().slice(0, 140),
          });
        }
      }
    }
  }

  findings.sort((a, b) => {
    const rank = { critical: 0, warning: 1, info: 2 };
    return rank[a.severity] - rank[b.severity];
  });

  const criticalCount = findings.filter((f) => f.severity === "critical").length;
  const warningCount = findings.filter((f) => f.severity === "warning").length;
  const infoCount = findings.filter((f) => f.severity === "info").length;
  const piiCount = findings.filter((f) => f.rule === "enterprise-pii-exposure").length;
  const score = Math.max(0, 100 - criticalCount * 25 - warningCount * 8 - infoCount * 2);
  const reviewPriority: SecurityScanReport["reviewPriority"] =
    criticalCount > 0 ? "critical" : warningCount >= 3 ? "high" : warningCount > 0 ? "standard" : "low";

  return {
    projectId,
    scannedFiles,
    criticalCount,
    warningCount,
    infoCount,
    piiCount,
    suppressedCount,
    reviewPriority,
    score,
    findings,
    scannedAt: new Date().toISOString(),
  };
}
