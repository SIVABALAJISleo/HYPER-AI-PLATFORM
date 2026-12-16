import Link from "next/link";
import { ArrowLeft, Cpu, Layers, Lock, Sparkles, Zap } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { BRAND } from "@/lib/brand";

export default function DocsPage() {
  return (
    <div className="min-h-screen bg-[#FAF9F6] text-neutral-950">
      <header className="sticky top-0 z-30 border-b border-black/[0.06] bg-[#FAF9F6]/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-5 sm:px-8">
          <Logo />
          <Link
            href="/"
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-hairline bg-surface-2 px-3.5 text-sm font-medium text-ink-2 transition-colors hover:bg-muted hover:text-ink"
          >
            <ArrowLeft className="size-4" />
            Back to Studio
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-5 py-12 sm:px-8">
        <div className="mb-10">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-brand/10 px-3 py-1 text-xs font-medium text-brand">
            <Sparkles className="size-3.5" />
            {BRAND.name} Documentation
          </span>
          <h1 className="mt-3 text-3xl font-semibold tracking-display text-ink sm:text-4xl">
            Build, edit, and ship apps in seconds
          </h1>
          <p className="mt-2 max-w-2xl text-base text-ink-2">
            Everything you need to know about generating apps, switching AI engines, editing visually, and managing credits in {BRAND.studioName}.
          </p>
        </div>

        <div className="grid gap-6 sm:grid-cols-2">
          <section className="bb-hairline rounded-2xl bg-surface-2 p-6 shadow-xs">
            <div className="flex items-center gap-2.5 text-base font-semibold text-ink">
              <Zap className="size-4 text-brand" />
              1. Quick Start
            </div>
            <p className="mt-2 text-sm leading-relaxed text-ink-2">
              Describe any web app in the prompt composer or pick a starter from <strong>HYPER templates</strong>. Name your project and click <strong>Create &amp; Build</strong> to generate and preview your app live.
            </p>
          </section>

          <section className="bb-hairline rounded-2xl bg-surface-2 p-6 shadow-xs">
            <div className="flex items-center gap-2.5 text-base font-semibold text-ink">
              <Cpu className="size-4 text-brand" />
              2. AI Engines
            </div>
            <p className="mt-2 text-sm leading-relaxed text-ink-2">
              {BRAND.studioName} supports fast multi-provider generation including <strong>Google Gemini</strong>, <strong>Groq</strong>, <strong>OpenRouter</strong>, and <strong>Mistral AI</strong>. Switch providers anytime from the prompt bar selector.
            </p>
          </section>

          <section className="bb-hairline rounded-2xl bg-surface-2 p-6 shadow-xs">
            <div className="flex items-center gap-2.5 text-base font-semibold text-ink">
              <Layers className="size-4 text-brand" />
              3. Visual Editor &amp; Code
            </div>
            <p className="mt-2 text-sm leading-relaxed text-ink-2">
              Inspect generated code in the built-in editor, toggle mobile/desktop preview, pin favorite projects to your sidebar, or export your project source anytime.
            </p>
          </section>

          <section className="bb-hairline rounded-2xl bg-surface-2 p-6 shadow-xs">
            <div className="flex items-center gap-2.5 text-base font-semibold text-ink">
              <Lock className="size-4 text-brand" />
              4. Credits &amp; Security
            </div>
            <p className="mt-2 text-sm leading-relaxed text-ink-2">
              Every new account receives starter credits. All requests are protected by strict Content Security Policy headers, rate limiting, and bot verification.
            </p>
          </section>
        </div>
      </main>
    </div>
  );
}
