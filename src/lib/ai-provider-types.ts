export type CloudLlmProviderId =
  | "gemini"
  | "groq"
  | "openrouter"
  | "mistral"
  | "openai"
  | "anthropic";
export type LocalAiProviderId = CloudLlmProviderId | "demo";
export type AiProviderId = LocalAiProviderId | "totalum";

export interface AiProviderInfo {
  id: AiProviderId;
  label: string;
  configured: boolean;
  defaultModel: string;
  models: string[];
  envVar: string;
}

export interface AppConfigPayload {
  configured: boolean;
  engine: "totalum" | "local" | "unconfigured";
  activeProvider: AiProviderId | null;
  providers: AiProviderInfo[];
}

export const LOCAL_PROVIDER_MODELS: Record<
  CloudLlmProviderId,
  { label: string; envVar: string; defaultModel: string; models: string[] }
> = {
  gemini: {
    label: "Google Gemini",
    envVar: "GEMINI_API_KEY",
    defaultModel: "gemini-3.5-flash-lite",
    models: ["gemini-3.5-flash-lite", "gemini-2.5-flash-lite", "gemini-2.0-flash"],
  },
  groq: {
    label: "Groq",
    envVar: "GROQ_API_KEY",
    defaultModel: "llama-3.3-70b-versatile",
    models: ["llama-3.3-70b-versatile", "llama-3.1-8b-instant", "qwen/qwen3-32b"],
  },
  openrouter: {
    label: "OpenRouter",
    envVar: "OPENROUTER_API_KEY",
    defaultModel: "google/gemini-2.5-flash",
    models: ["google/gemini-2.5-flash", "anthropic/claude-3.5-sonnet", "openai/gpt-4o-mini"],
  },
  mistral: {
    label: "Mistral AI",
    envVar: "MISTRAL_API_KEY",
    defaultModel: "mistral-large-latest",
    models: ["mistral-large-latest", "codestral-latest", "mistral-small-latest"],
  },
  openai: {
    label: "OpenAI",
    envVar: "OPENAI_API_KEY",
    defaultModel: "gpt-4o",
    models: ["gpt-4o", "gpt-4.1", "o4-mini", "gpt-4o-mini"],
  },
  anthropic: {
    label: "Anthropic Claude",
    envVar: "ANTHROPIC_API_KEY",
    defaultModel: "claude-sonnet-4-20250514",
    models: ["claude-sonnet-4-20250514", "claude-3-7-sonnet-20250219", "claude-3-5-haiku-20241022"],
  },
};

export const DEMO_PROVIDER_INFO: AiProviderInfo = {
  id: "demo",
  label: "Offline Demo Builder",
  configured: true,
  defaultModel: "offline-demo",
  models: ["offline-demo"],
  envVar: "",
};
