import Link from "next/link";
import { ArrowLeft, Sparkles } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { BRAND } from "@/lib/brand";

const RELEASES = [
  {
    version: "v2.4",
    date: "December 2026",
    title: "102+ HYPER Templates, Connectors & PostgreSQL Snapshots",
    items: [
      "Added 102 categorized templates across 3D & Spatial, AI & Agents, SaaS, E-Commerce, Fintech, and DevTools.",
      "Launched the searchable Connectors catalog and Build / Chat / Plan prompt modes (Alt+P).",
      "Added durable Neon PostgreSQL snapshot persistence so previews never break on refresh.",
    ],
  },
  {
    version: "v2.3",
    date: "December 2026",
    title: "Multi-Provider AI Engine & Speed Optimizations",
    items: [
      "Integrated Google Gemini (gemini-3.5-flash-lite), OpenAI, Anthropic Claude, Groq, OpenRouter, and Mistral AI.",
      "Added automatic provider fallback and zero-thinking-latency mode for 1–3 second responses.",
    ],
  },
  {
    version: "v2.2",
    date: "December 2026",
    title: "Edge Security, BotID & Fluid Compute",
    items: [
      "Enabled strict CSP, HSTS, COOP, BotID verification, and bounded rate limiting.",
      "Configured Vercel Fluid Compute and CDN static asset caching for high-traffic resilience.",
    ],
  },
];

export default function ChangelogPage() {
  return (
    <div className="min-h-screen bg-[#FAF9F6] text-neutral-950">
      <header className="sticky top-0 z-30 border-b border-black/[0.06] bg-[#FAF9F6]/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between px-5 sm:px-8">
          <Logo />
          <Link
            href="/"
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-hairline bg-surface-2 px-3.5 text-sm font-medium text-ink-2 hover:bg-muted hover:text-ink"
          >
            <ArrowLeft className="size-4" />
            Back to Studio
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-5 py-12 sm:px-8">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-brand/10 px-3 py-1 text-xs font-medium text-brand">
          <Sparkles className="size-3.5" />
          {BRAND.name} Changelog
        </span>
        <h1 className="mt-3 text-3xl font-semibold tracking-display text-ink sm:text-4xl">
          What&apos;s new in {BRAND.studioName}
        </h1>

        <div className="mt-10 space-y-8">
          {RELEASES.map((rel) => (
            <article key={rel.version} className="bb-hairline rounded-2xl bg-surface-2 p-6 shadow-xs">
              <div className="flex items-center gap-3 text-xs text-ink-3">
                <span className="rounded-full bg-brand/10 px-2.5 py-0.5 font-semibold text-brand">{rel.version}</span>
                <span>{rel.date}</span>
              </div>
              <h2 className="mt-2 text-lg font-semibold text-ink">{rel.title}</h2>
              <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-ink-2">
                {rel.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </main>
    </div>
  );
}
