import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Globe, Layers, Sparkles, Users } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { BRAND } from "@/lib/brand";

export const metadata: Metadata = {
  title: `Community | ${BRAND.name}`,
  description: `Connect with builders, explore remixes, and discover templates in the ${BRAND.name} community.`,
};

export default function CommunityPage() {
  return (
    <div className="min-h-screen bg-[#FAF9F6] text-neutral-950">
      <header className="sticky top-0 z-30 border-b border-black/[0.06] bg-[#FAF9F6]/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-5 sm:px-8">
          <Logo />
          <div className="flex items-center gap-4 text-sm">
            <Link href="/showcase" className="text-neutral-600 hover:text-neutral-950">Showcase</Link>
            <Link href="/pricing" className="text-neutral-600 hover:text-neutral-950">Pricing</Link>
            <Link
              href="/signup"
              className="inline-flex h-8 items-center rounded-full bg-neutral-950 px-4 text-xs font-medium text-white hover:bg-neutral-800"
            >
              Get started
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-16 sm:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-black/10 bg-white px-3 py-1 text-xs font-medium text-neutral-700">
            <Sparkles className="size-3.5 text-blue-600" />
            {BRAND.name} Community
          </span>
          <h1 className="mt-4 text-4xl font-semibold tracking-tight text-neutral-950 sm:text-5xl">
            Build together with creators worldwide
          </h1>
          <p className="mt-3 text-base text-neutral-600">
            Remix open community templates, collaborate in real time, and share full-stack apps built on {BRAND.name}.
          </p>
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/showcase"
              className="inline-flex h-10 items-center gap-2 rounded-full bg-neutral-950 px-5 text-sm font-medium text-white hover:bg-neutral-800"
            >
              Explore Showcase
              <ArrowRight className="size-4" />
            </Link>
            <Link
              href="/docs"
              className="inline-flex h-10 items-center rounded-full border border-black/15 bg-white px-5 text-sm font-medium text-neutral-900 hover:bg-neutral-50"
            >
              Read Documentation
            </Link>
          </div>
        </div>

        <div className="mt-14 grid gap-5 md:grid-cols-3">
          {[
            {
              icon: Globe,
              tint: "text-blue-600",
              title: "One-Click Remixing",
              desc: "Clone public apps and templates straight into your workspace and iterate with AI immediately.",
              href: "/showcase",
              cta: "Browse templates",
            },
            {
              icon: Users,
              tint: "text-pink-600",
              title: "Live Co-Editing",
              desc: "Edit source files alongside teammates using conflict-free Yjs multiplayer cursors.",
              href: "/docs",
              cta: "Learn how it works",
            },
            {
              icon: Layers,
              tint: "text-orange-600",
              title: "Open Architecture",
              desc: "Export clean Next.js + TypeScript code to GitHub anytime with zero platform lock-in.",
              href: "/pricing",
              cta: "Compare plans",
            },
          ].map((card) => (
            <div key={card.title} className="rounded-3xl border border-black/[0.08] bg-white p-6 shadow-xs flex flex-col justify-between">
              <div>
                <card.icon className={`size-6 ${card.tint}`} />
                <h2 className="mt-4 text-lg font-semibold text-neutral-950">{card.title}</h2>
                <p className="mt-2 text-sm text-neutral-600">{card.desc}</p>
              </div>
              <Link
                href={card.href}
                className="mt-5 inline-flex h-9 w-fit items-center rounded-full border border-black/15 bg-[#FAF9F6] px-4 text-xs font-medium text-neutral-900 hover:bg-neutral-100"
              >
                {card.cta}
              </Link>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
