"use client";

import { KeyRound, ShieldAlert } from "lucide-react";
import type { AppConfigPayload } from "@/lib/ai-provider-types";
import { BRAND } from "@/lib/brand";

interface SetupBannersProps {
  config?: AppConfigPayload | null;
}

/**
 * Displays server-side configuration guidance when AI provider env vars
 * are not configured yet. Secrets must only ever be added on the server (`.env.local`),
 * never entered or persisted from client browser requests.
 */
export function SetupBanners({ config }: SetupBannersProps) {
  if (config?.configured) {
    return null;
  }

  return (
    <div className="mx-auto max-w-2xl rounded-2xl border border-warning/30 bg-warning-subtle/40 p-4 text-sm text-ink shadow-xs">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-warning/15 text-warning">
          <KeyRound className="size-4" />
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-center gap-2 font-medium text-ink">
            <span>Server configuration required to generate apps</span>
          </div>
          <p className="text-xs leading-relaxed text-ink-2">
            Add an AI provider key (<code className="rounded bg-black/5 px-1.5 py-0.5 font-mono text-[11px]">GEMINI_API_KEY</code>,{" "}
            <code className="rounded bg-black/5 px-1.5 py-0.5 font-mono text-[11px]">OPENAI_API_KEY</code>,{" "}
            <code className="rounded bg-black/5 px-1.5 py-0.5 font-mono text-[11px]">ANTHROPIC_API_KEY</code>, or{" "}
            <code className="rounded bg-black/5 px-1.5 py-0.5 font-mono text-[11px]">GROQ_API_KEY</code>) to{" "}
            <code className="rounded bg-black/5 px-1.5 py-0.5 font-mono text-[11px]">.env.local</code> on the server and restart{" "}
            <code className="rounded bg-black/5 px-1.5 py-0.5 font-mono text-[11px]">npm run dev</code>.
            For security, API keys are strictly server-side and are never editable from the browser.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-0.5 text-xs text-ink-3">
            <span className="inline-flex items-center gap-1">
              <ShieldAlert className="size-3.5" />
              Server-only credentials
            </span>
            <a
              href={BRAND.docsUrl}
              className="font-medium text-ink underline-offset-4 hover:underline"
            >
              HYPER API docs
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
