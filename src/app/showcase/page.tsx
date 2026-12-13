import Link from "next/link";
import { ArrowLeft, ArrowUpRight, Sparkles } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { BRAND } from "@/lib/brand";
import { HYPER_TEMPLATES } from "@/components/workspace/HyperTemplatesGrid";

export default function ShowcasePage() {
  const featured = HYPER_TEMPLATES.slice(0, 12);

  return (
    <div className="min-h-screen bg-surface-1 text-ink">
      <header className="border-b border-hairline bg-surface-2/80 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5 sm:px-8">
          <Logo />
          <div className="flex items-center gap-3">
            <Link href="/pricing" className="text-sm text-ink-2 hover:text-ink">Pricing</Link>
            <Link
              href="/"
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-hairline bg-surface-2 px-3.5 text-sm font-medium text-ink-2 hover:bg-muted hover:text-ink"
            >
              <ArrowLeft className="size-4" />
              Back to Studio
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-12 sm:px-8">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-brand/10 px-3 py-1 text-xs font-medium text-brand">
          <Sparkles className="size-3.5" />
          {BRAND.name} Showcase
        </span>
        <h1 className="mt-3 text-3xl font-semibold tracking-display text-ink sm:text-4xl">
          Community Showcase &amp; Remix Gallery
        </h1>
        <p className="mt-2 max-w-2xl text-base text-ink-2">
          Explore production-ready apps built with {BRAND.studioName} and remix any project in one click.
        </p>

        <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {featured.map((item) => (
            <div key={item.id} className="bb-hairline flex flex-col justify-between rounded-2xl bg-surface-2 p-5 shadow-xs">
              <div>
                <span className="inline-flex rounded-full bg-brand/10 px-2.5 py-0.5 text-[11px] font-medium text-brand">
                  {item.category}
                </span>
                <h2 className="mt-3 text-base font-semibold text-ink">{item.title}</h2>
                <p className="mt-1 text-sm text-ink-3">{item.subtitle}</p>
              </div>
              <Link
                href={`/?prompt=${encodeURIComponent(item.prompt)}`}
                className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-brand hover:underline"
              >
                Remix in Studio
                <ArrowUpRight className="size-3.5" />
              </Link>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
