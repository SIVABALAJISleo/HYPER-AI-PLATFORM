import {
  DEMO_PROVIDER_INFO,
  LOCAL_PROVIDER_MODELS,
  type AiProviderId,
  type AiProviderInfo,
  type AppConfigPayload,
  type CloudLlmProviderId,
  type LocalAiProviderId,
} from "@/lib/ai-provider-types";
import { generateDemoAppFiles } from "@/lib/local-ai/demo-generator";

import type { AgentMode } from "@/lib/vcaas-types";

export interface GeneratedFileChange {
  path: string;
  content: string;
}

export interface GeneratedAppOutput {
  summary: string;
  files: GeneratedFileChange[];
  deletePaths: string[];
}

export interface LocalAttachmentPayload {
  name: string;
  description?: string;
  mimeType?: string;
  base64Data?: string;
  textSnippet?: string;
}

export interface GenerateAppParams {
  provider: LocalAiProviderId;
  model?: string;
  prompt: string;
  mode?: AgentMode;
  existingFiles: Record<string, string>;
  conversation: { author: "user" | "agent"; message: string }[];
  attachments?: LocalAttachmentPayload[];
  abortSignal?: AbortSignal;
}

function readEnv(name: string): string {
  return (process.env[name] || "").trim();
}

function readKeysForProvider(provider: CloudLlmProviderId): string[] {
  const primaryName = LOCAL_PROVIDER_MODELS[provider].envVar;
  const pluralName = `${primaryName}S`;
  const rawList = [readEnv(primaryName), readEnv(pluralName)]
    .filter(Boolean)
    .flatMap((v) => v.split(/[\s,;]+/))
    .map((k) => k.trim())
    .filter(Boolean);
  return Array.from(new Set(rawList));
}

export function isTotalumKeyConfigured(): boolean {
  return Boolean(readEnv("TOTALUM_VCAAS_API_KEY") || readEnv("VCAAS_API_KEY"));
}

export function isLocalProviderConfigured(provider: CloudLlmProviderId): boolean {
  return readKeysForProvider(provider).length > 0;
}

const CLOUD_PROVIDER_IDS: readonly CloudLlmProviderId[] = [
  "gemini",
  "groq",
  "openrouter",
  "mistral",
  "openai",
  "anthropic",
];

function isCloudProviderId(value: string): value is CloudLlmProviderId {
  return (CLOUD_PROVIDER_IDS as readonly string[]).includes(value);
}

export function defaultModelForProvider(provider: LocalAiProviderId): string {
  if (provider === "demo") return DEMO_PROVIDER_INFO.defaultModel;
  if (provider === "gemini") return readEnv("GEMINI_MODEL") || LOCAL_PROVIDER_MODELS.gemini.defaultModel;
  if (provider === "groq") return readEnv("GROQ_MODEL") || LOCAL_PROVIDER_MODELS.groq.defaultModel;
  if (provider === "openrouter") return readEnv("OPENROUTER_MODEL") || LOCAL_PROVIDER_MODELS.openrouter.defaultModel;
  if (provider === "mistral") return readEnv("MISTRAL_MODEL") || LOCAL_PROVIDER_MODELS.mistral.defaultModel;
  if (provider === "openai") return readEnv("OPENAI_MODEL") || LOCAL_PROVIDER_MODELS.openai.defaultModel;
  return readEnv("ANTHROPIC_MODEL") || LOCAL_PROVIDER_MODELS.anthropic.defaultModel;
}

export function getAppConfigPayload(): AppConfigPayload {
  const totalumConfigured = isTotalumKeyConfigured();
  const forced = readEnv("AI_PROVIDER").toLowerCase();

  const providers: AiProviderInfo[] = [
    ...CLOUD_PROVIDER_IDS.map((id) => ({
      id,
      label: LOCAL_PROVIDER_MODELS[id].label,
      configured: isLocalProviderConfigured(id),
      defaultModel: defaultModelForProvider(id),
      models: LOCAL_PROVIDER_MODELS[id].models,
      envVar: LOCAL_PROVIDER_MODELS[id].envVar,
    })),
    {
      id: "totalum",
      label: "Totalum Cloud",
      configured: totalumConfigured,
      defaultModel: "auto",
      models: ["auto", "cheap", "normal", "expensive"],
      envVar: "TOTALUM_VCAAS_API_KEY",
    },
    DEMO_PROVIDER_INFO,
  ];

  const firstLocal = CLOUD_PROVIDER_IDS.find((id) => isLocalProviderConfigured(id)) ?? null;

  let engine: AppConfigPayload["engine"] = "unconfigured";
  let activeProvider: AiProviderId | null = null;
  let configured = false;

  if (forced === "totalum") {
    engine = totalumConfigured ? "totalum" : "unconfigured";
    activeProvider = totalumConfigured ? "totalum" : null;
    configured = totalumConfigured;
  } else if (isCloudProviderId(forced)) {
    const ok = isLocalProviderConfigured(forced);
    engine = ok ? "local" : "unconfigured";
    activeProvider = ok ? forced : null;
    configured = ok;
  } else if (forced === "local") {
    engine = firstLocal ? "local" : "unconfigured";
    activeProvider = firstLocal;
    configured = Boolean(firstLocal);
  } else if (totalumConfigured) {
    engine = "totalum";
    activeProvider = "totalum";
    configured = true;
  } else if (firstLocal) {
    engine = "local";
    activeProvider = firstLocal;
    configured = true;
  }

  return { configured, engine, activeProvider, providers };
}

export function shouldUseLocalEngine(): boolean {
  const forced = readEnv("AI_PROVIDER").toLowerCase();
  if (forced === "totalum") return false;
  if (forced === "local" || isCloudProviderId(forced)) return true;
  return !isTotalumKeyConfigured();
}

export function resolveLocalProviderAndModel(
  requestedProvider?: string | null,
  requestedModel?: string | null
): { provider: LocalAiProviderId; model: string } | null {
  if (requestedProvider === "demo") {
    return { provider: "demo", model: DEMO_PROVIDER_INFO.defaultModel };
  }

  if (requestedProvider && isCloudProviderId(requestedProvider)) {
    if (!isLocalProviderConfigured(requestedProvider)) {
      return null;
    }
    const model = requestedModel?.trim() || defaultModelForProvider(requestedProvider);
    return { provider: requestedProvider, model };
  }

  const forced = readEnv("AI_PROVIDER").toLowerCase();
  if (isCloudProviderId(forced)) {
    if (!isLocalProviderConfigured(forced)) return null;
    return { provider: forced, model: defaultModelForProvider(forced) };
  }

  for (const id of CLOUD_PROVIDER_IDS) {
    if (isLocalProviderConfigured(id)) {
      return { provider: id, model: defaultModelForProvider(id) };
    }
  }
  return { provider: "demo", model: DEMO_PROVIDER_INFO.defaultModel };
}

export function sanitizeGeneratedPath(rawPath: string): string | null {
  if (typeof rawPath !== "string" || rawPath.includes("\0")) return null;
  const normalized = rawPath.replace(/\\/g, "/").replace(/^\/+/, "").trim();
  if (!normalized) return null;
  const segments = normalized.split("/").filter(Boolean);
  if (segments.length === 0) return null;
  if (segments.some((s) => s === "." || s === ".." || s === ".git" || s === "node_modules")) return null;
  return segments.join("/");
}

function buildSystemPrompt(mode: AgentMode = "build"): string {
  if (mode === "chat") {
    return [
      "You are HYPER AI in READ-ONLY CHAT MODE.",
      "Do NOT modify, create, or delete any project files. Always return \"files\": [] and \"deletePaths\": [].",
      "Answer the user's question accurately, concisely, and strictly from the provided CURRENT PROJECT FILES and RECENT CONVERSATION.",
      "",
      "OUTPUT FORMAT — return ONLY a single valid JSON object with this exact shape:",
      "{",
      '  "summary": "Your detailed Markdown answer referencing exact file paths, components, and behavior found in the codebase.",',
      '  "files": [],',
      '  "deletePaths": []',
      "}",
    ].join("\n");
  }

  if (mode === "plan") {
    return [
      "You are HYPER AI in ARCHITECTURAL PLAN MODE (Read-Only Specification).",
      "CRITICAL: Do NOT write, modify, or return code files yet. Always return \"files\": [] and \"deletePaths\": [].",
      "Analyze CURRENT PROJECT FILES and produce a clear, concrete, reviewable Markdown architectural plan inside \"summary\" so the user can approve and build it next.",
      "",
      "The Markdown plan MUST include sections:",
      "## Overview",
      "## Files to Create & Modify",
      "## Data & State / Schema Changes",
      "## UI Routes & Components",
      "## Implementation Steps",
      "",
      "OUTPUT FORMAT — return ONLY a single valid JSON object with this exact shape:",
      "{",
      '  "summary": "## Overview\\n...full structured Markdown plan...",',
      '  "files": [],',
      '  "deletePaths": []',
      "}",
    ].join("\n");
  }

  return [
    "You are HYPER AI, an expert full-stack web designer and front-end engineer.",
    "Your job is to build or update complete, interactive, visually polished web applications from the user's prompt.",
    "CRITICAL: ALWAYS include a root 'index.html' file (complete, self-contained HTML5 with Tailwind CSS CDN `<script src=\"https://cdn.tailwindcss.com\"></script>` and interactive JavaScript) so the live preview renders immediately.",
    "",
    "OUTPUT FORMAT — return ONLY a single valid JSON object (no surrounding markdown prose) with this exact shape:",
    '{',
    '  "summary": "Concise 1-3 sentence description of what you built or changed",',
    '  "files": [',
    '    { "path": "index.html", "content": "..." },',
    '    { "path": "styles.css", "content": "..." },',
    '    { "path": "app.js", "content": "..." }',
    '  ],',
    '  "deletePaths": []',
    '}',
    "",
    "REQUIREMENTS FOR GENERATED APPS:",
    "1. Always include a complete working `index.html` entry point (using relative `./styles.css` and `./app.js` paths, never `/styles.css`).",
    "2. You may load Tailwind CSS via `<script src=\"https://cdn.tailwindcss.com\"></script>` and/or Lucide/Google Fonts CDN, plus custom CSS in `styles.css`.",
    "3. Write rich, interactive, realistic UI with working client-side state (localStorage persistence where helpful), sample seed data, forms, modals, filters, and clean responsive layout.",
    "4. When modifying an existing project, return every file you created or modified with its FULL updated content (not diffs or placeholders like `// ... existing code ...`).",
    "5. Keep paths relative (e.g., `index.html`, `styles.css`, `app.js`, `components/chart.js`).",
  ].join("\n");
}

function buildUserPrompt(params: GenerateAppParams): string {
  const sections: string[] = [];

  const fileEntries = Object.entries(params.existingFiles);
  if (fileEntries.length > 0) {
    sections.push("CURRENT PROJECT FILES:");
    let budget = 45_000;
    for (const [filePath, content] of fileEntries.sort(([a], [b]) => a.localeCompare(b))) {
      if (budget <= 0) {
        sections.push(`- ${filePath} (${content.length} chars, omitted due to context limit)`);
        continue;
      }
      const slice = content.length > 14_000 ? `${content.slice(0, 14_000)}\n/* ... truncated ... */` : content;
      budget -= slice.length;
      sections.push(`\n--- FILE: ${filePath} ---\n${slice}`);
    }
  }

  const recentHistory = params.conversation.slice(-6);
  if (recentHistory.length > 0) {
    sections.push("\nRECENT CONVERSATION:");
    for (const msg of recentHistory) {
      sections.push(`[${msg.author.toUpperCase()}]: ${msg.message.slice(0, 800)}`);
    }
  }

  if (params.attachments && params.attachments.length > 0) {
    sections.push("\nATTACHED FILES:");
    for (const att of params.attachments) {
      sections.push(`- ${att.name}${att.description ? `: ${att.description}` : ""}`);
      if (att.textSnippet) {
        sections.push(`Content excerpt of ${att.name}:\n${att.textSnippet.slice(0, 4000)}`);
      }
    }
  }

  sections.push(`\nUSER REQUEST:\n${params.prompt}`);
  return sections.join("\n");
}

function extractFirstJsonObject(text: string): string | null {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;

  const start = candidate.indexOf("{");
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < candidate.length; i++) {
    const ch = candidate[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        return candidate.slice(start, i + 1);
      }
    }
  }
  return null;
}

export function parseAiJsonResponse(rawText: string, allowEmptyFiles = false): GeneratedAppOutput {
  const jsonStr = extractFirstJsonObject(rawText);
  if (!jsonStr) {
    if (allowEmptyFiles && rawText.trim()) {
      return { summary: rawText.trim(), files: [], deletePaths: [] };
    }
    throw new Error("The AI response did not contain a valid JSON project payload.");
  }

  const parsed = JSON.parse(jsonStr) as {
    summary?: unknown;
    files?: unknown;
    deletePaths?: unknown;
  };

  if (!Array.isArray(parsed.files)) {
    if (allowEmptyFiles && typeof parsed.summary === "string" && parsed.summary.trim()) {
      return { summary: parsed.summary.trim(), files: [], deletePaths: [] };
    }
    throw new Error("The AI response JSON is missing a `files` array.");
  }

  const files: GeneratedFileChange[] = [];
  if (!allowEmptyFiles) {
    for (const item of parsed.files) {
      if (!item || typeof item !== "object") continue;
      const rec = item as { path?: unknown; content?: unknown };
      if (typeof rec.path !== "string" || typeof rec.content !== "string") continue;
      const safePath = sanitizeGeneratedPath(rec.path);
      if (!safePath) continue;
      files.push({ path: safePath, content: rec.content });
    }
  }

  if (files.length === 0 && !allowEmptyFiles) {
    throw new Error("The AI response contained no valid files to write.");
  }

  const deletePaths: string[] = [];
  if (!allowEmptyFiles && Array.isArray(parsed.deletePaths)) {
    for (const p of parsed.deletePaths) {
      if (typeof p !== "string") continue;
      const safe = sanitizeGeneratedPath(p);
      if (safe) deletePaths.push(safe);
    }
  }

  return {
    summary: typeof parsed.summary === "string" && parsed.summary.trim()
      ? parsed.summary.trim()
      : `Updated ${files.length} file${files.length === 1 ? "" : "s"}.`,
    files,
    deletePaths,
  };
}

async function callGemini(
  apiKey: string,
  model: string,
  systemPrompt: string,
  userPrompt: string,
  attachments: LocalAttachmentPayload[],
  signal?: AbortSignal
): Promise<string> {
  if (!apiKey) throw new Error("GEMINI_API_KEY is not configured.");

  const parts: Record<string, unknown>[] = [{ text: userPrompt }];
  for (const att of attachments) {
    if (att.base64Data && att.mimeType?.startsWith("image/")) {
      parts.push({ inlineData: { mimeType: att.mimeType, data: att.base64Data } });
    }
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal,
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: "user", parts }],
      generationConfig: {
        temperature: 0.4,
        responseMimeType: "application/json",
        ...(model.includes("2.5") ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
      },
    }),
  });

  const body = (await res.json().catch(() => null)) as {
    error?: { message?: string };
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  } | null;

  if (!res.ok) {
    throw new Error(body?.error?.message || `Gemini API error (${res.status})`);
  }

  const text = body?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
  if (!text.trim()) throw new Error("Gemini returned an empty response.");
  return text;
}

async function callOpenAICompatible(
  label: string,
  apiKey: string,
  baseUrl: string,
  model: string,
  systemPrompt: string,
  userPrompt: string,
  attachments: LocalAttachmentPayload[],
  signal?: AbortSignal
): Promise<string> {

  const userContent: Record<string, unknown>[] = [{ type: "text", text: userPrompt }];
  for (const att of attachments) {
    if (att.base64Data && att.mimeType?.startsWith("image/")) {
      userContent.push({
        type: "image_url",
        image_url: { url: `data:${att.mimeType};base64,${att.base64Data}` },
      });
    }
  }

  const payload: Record<string, unknown> = {
    model,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userContent },
    ],
  };

  if (!/^o[134]/i.test(model)) {
    payload.temperature = 0.4;
    payload.response_format = { type: "json_object" };
  }

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    signal,
    body: JSON.stringify(payload),
  });

  const body = (await res.json().catch(() => null)) as {
    error?: { message?: string };
    choices?: { message?: { content?: string } }[];
  } | null;

  if (!res.ok) {
    throw new Error(body?.error?.message || `${label} API error (${res.status})`);
  }

  const text = body?.choices?.[0]?.message?.content || "";
  if (!text.trim()) throw new Error(`${label} returned an empty response.`);
  return text;
}

async function callAnthropic(
  apiKey: string,
  model: string,
  systemPrompt: string,
  userPrompt: string,
  attachments: LocalAttachmentPayload[],
  signal?: AbortSignal
): Promise<string> {
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY is not configured.");

  const userContent: Record<string, unknown>[] = [];
  for (const att of attachments) {
    if (att.base64Data && (att.mimeType === "image/png" || att.mimeType === "image/jpeg" || att.mimeType === "image/webp" || att.mimeType === "image/gif")) {
      userContent.push({
        type: "image",
        source: { type: "base64", media_type: att.mimeType, data: att.base64Data },
      });
    }
  }
  userContent.push({ type: "text", text: userPrompt });

  const workspaceId = readEnv("ANTHROPIC_WORKSPACE_ID");
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      ...(workspaceId ? { "anthropic-workspace-id": workspaceId } : {}),
    },
    signal,
    body: JSON.stringify({
      model,
      max_tokens: 16_384,
      temperature: 0.4,
      system: systemPrompt,
      messages: [{ role: "user", content: userContent }],
    }),
  });

  const body = (await res.json().catch(() => null)) as {
    error?: { message?: string };
    content?: { type?: string; text?: string }[];
  } | null;

  if (!res.ok) {
    throw new Error(body?.error?.message || `Anthropic API error (${res.status})`);
  }

  const text = body?.content?.filter((c) => c.type === "text").map((c) => c.text || "").join("") || "";
  if (!text.trim()) throw new Error("Anthropic returned an empty response.");
  return text;
}

async function callProviderWithKey(
  provider: Exclude<LocalAiProviderId, "demo">,
  apiKey: string,
  model: string,
  systemPrompt: string,
  userPrompt: string,
  attachments: LocalAttachmentPayload[],
  signal?: AbortSignal
): Promise<string> {
  if (provider === "gemini") {
    return callGemini(apiKey, model, systemPrompt, userPrompt, attachments, signal);
  }
  if (provider === "openai") {
    const baseUrl = (readEnv("OPENAI_BASE_URL") || "https://api.openai.com/v1").replace(/\/+$/, "");
    return callOpenAICompatible("OpenAI", apiKey, baseUrl, model, systemPrompt, userPrompt, attachments, signal);
  }
  if (provider === "groq") {
    return callOpenAICompatible("Groq", apiKey, "https://api.groq.com/openai/v1", model, systemPrompt, userPrompt, attachments, signal);
  }
  if (provider === "openrouter") {
    return callOpenAICompatible("OpenRouter", apiKey, "https://openrouter.ai/api/v1", model, systemPrompt, userPrompt, attachments, signal);
  }
  if (provider === "mistral") {
    return callOpenAICompatible("Mistral AI", apiKey, "https://api.mistral.ai/v1", model, systemPrompt, userPrompt, attachments, signal);
  }
  return callAnthropic(apiKey, model, systemPrompt, userPrompt, attachments, signal);
}

function buildProviderFailoverQueue(
  requestedProvider: LocalAiProviderId,
  requestedModel?: string
): { provider: CloudLlmProviderId; apiKey: string; model: string }[] {
  const orderedProviders: CloudLlmProviderId[] = [];
  if (requestedProvider !== "demo") orderedProviders.push(requestedProvider);
  for (const id of CLOUD_PROVIDER_IDS) {
    if (!orderedProviders.includes(id)) orderedProviders.push(id);
  }

  const queue: { provider: CloudLlmProviderId; apiKey: string; model: string }[] = [];
  for (const provider of orderedProviders) {
    const keys = readKeysForProvider(provider);
    if (keys.length === 0) continue;

    const primaryModel =
      provider === requestedProvider && requestedModel?.trim()
        ? requestedModel.trim()
        : defaultModelForProvider(provider);

    const candidateModels = Array.from(
      new Set([primaryModel, ...LOCAL_PROVIDER_MODELS[provider].models])
    ).slice(0, 2);

    for (const apiKey of keys) {
      for (const m of candidateModels) {
        queue.push({ provider, apiKey, model: m });
      }
    }
  }
  return queue;
}

export async function generateAppFiles(params: GenerateAppParams): Promise<GeneratedAppOutput> {
  const mode: AgentMode = params.mode === "plan" || params.mode === "chat" ? params.mode : "build";
  const allowEmpty = mode !== "build";

  const demoFallback = (): GeneratedAppOutput => {
    if (mode === "chat") {
      const paths = Object.keys(params.existingFiles).sort();
      return {
        summary: `**Project Files Overview (Read-Only Chat):**\n\nThis project currently has **${paths.length} file${paths.length === 1 ? "" : "s"}**: ${paths.map((p) => `\`${p}\``).join(", ") || "none yet"}.`,
        files: [],
        deletePaths: [],
      };
    }
    if (mode === "plan") {
      const paths = Object.keys(params.existingFiles).sort();
      return {
        summary: [
          `## Overview`,
          `Architectural plan for: **${params.prompt.slice(0, 200)}**`,
          ``,
          `## Files to Create & Modify`,
          `- \`index.html\` — Semantic responsive layout, interactive controls, and clean navigation`,
          `- \`styles.css\` — Custom typography, color tokens, and layout utility polish`,
          `- \`app.js\` — Client-side state management, filtering, and local persistence`,
          ...(paths.length > 0 ? [`- Existing files inspected: ${paths.slice(0, 6).map((p) => `\`${p}\``).join(", ")}`] : []),
          ``,
          `## Data & State / Schema Changes`,
          `- Local structured state with instant updates and form validation`,
          ``,
          `## UI Routes & Components`,
          `- Primary workspace view, interactive cards, filter/search controls, and responsive detail modal`,
          ``,
          `## Implementation Steps`,
          `1. Build semantic HTML structure and Tailwind utility layout in \`index.html\``,
          `2. Add interactive event handlers and local persistence in \`app.js\``,
          `3. Style cohesive light/dark accents and transitions in \`styles.css\``,
        ].join("\n"),
        files: [],
        deletePaths: [],
      };
    }
    return generateDemoAppFiles(params.prompt, params.existingFiles);
  };

  if (params.provider === "demo") {
    return demoFallback();
  }

  const systemPrompt = buildSystemPrompt(mode);
  const userPrompt = buildUserPrompt(params);
  const attachments = params.attachments || [];
  const attempts = buildProviderFailoverQueue(params.provider, params.model);

  for (const attempt of attempts) {
    if (params.abortSignal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
    try {
      const timeoutSig = AbortSignal.timeout(25_000);
      const attemptSignal = params.abortSignal
        ? AbortSignal.any([params.abortSignal, timeoutSig])
        : timeoutSig;
      const rawText = await callProviderWithKey(
        attempt.provider,
        attempt.apiKey,
        attempt.model,
        systemPrompt,
        userPrompt,
        attachments,
        attemptSignal
      );
      return parseAiJsonResponse(rawText, allowEmpty);
    } catch (err) {
      if (params.abortSignal?.aborted || (err instanceof Error && err.name === "AbortError")) {
        throw err;
      }
      console.warn(
        `[local-ai] Auto-rotating past ${attempt.provider}/${attempt.model}:`,
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  // Every configured external key failed/expired or hit rate limits -> keep building with offline resilient engine
  console.warn("[local-ai] All cloud AI keys failed or expired; using built-in resilient builder fallback.");
  return demoFallback();
}

export type ByokProviderId =
  | "gemini"
  | "groq"
  | "cerebras"
  | "openrouter"
  | "openai"
  | "anthropic"
  | "custom";

export interface ByokConfig {
  provider: ByokProviderId;
  apiKey: string;
  baseUrl?: string;
}

const BYOK_STORAGE_KEY = "hyper_byok_config_v1";

export function getClientByokConfig(): ByokConfig | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(BYOK_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ByokConfig;
    return parsed?.apiKey ? parsed : null;
  } catch {
    return null;
  }
}

export function saveClientByokConfig(config: ByokConfig): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(BYOK_STORAGE_KEY, JSON.stringify(config));
}

export function clearClientByokConfig(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(BYOK_STORAGE_KEY);
}

export function isManagedLlmPoolEnabled(): boolean {
  return typeof process !== "undefined" && process.env?.HYPER_MANAGED_LLM_ENABLED === "true";
}
