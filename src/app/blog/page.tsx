import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Sparkles } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { BRAND } from "@/lib/brand";

export const metadata: Metadata = {
  title: `Blog | ${BRAND.name}`,
  description: `Engineering stories, product updates, and guides from ${BRAND.name}.`,
};

const POSTS = [
  {
    category: "Engineering",
    date: "Dec 2026",
    title: "Running Full React + PostgreSQL Sandboxes Directly in the Browser",
    excerpt: "How HYPER AI PLATFORM pairs esbuild-wasm with isolated PGlite Postgres databases for instant zero-latency previews.",
    href: "/docs",
  },
  {
    category: "Security",
    date: "Dec 2026",
    title: "Reachability-Filtered Dependency Triage and SAST Pre-Publish Gates",
    excerpt: "Separating actionable imported CVEs from unused transitive dependencies using AST import-graph analysis.",
    href: "/security",
  },
  {
    category: "Product",
    date: "Dec 2026",
    title: "Two-Way GitHub Sync, Automated CI, and Customer BYO-Cloud",
    excerpt: "Keep 100% code ownership while offloading full-stack builds and deployments to your own cloud or managed tier.",
    href: "/enterprise",
  },
];

export default function BlogPage() {
  return (
    <div className="min-h-screen bg-[#FAF9F6] text-neutral-950">
      <header className="sticky top-0 z-30 border-b border-black/[0.06] bg-[#FAF9F6]/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-5 sm:px-8">
          <Logo />
          <div className="flex items-center gap-4 text-sm">
            <Link href="/changelog" className="text-neutral-600 hover:text-neutral-950">Changelog</Link>
            <Link href="/showcase" className="text-neutral-600 hover:text-neutral-950">Showcase</Link>
            <Link
              href="/signup"
              className="inline-flex h-8 items-center rounded-full bg-neutral-950 px-4 text-xs font-medium text-white hover:bg-neutral-800"
            >
              Get started
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-14 sm:px-8">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-black/10 bg-white px-3 py-1 text-xs font-medium text-neutral-700">
          <Sparkles className="size-3.5 text-blue-600" />
          Blog
        </span>
        <h1 className="mt-3 text-4xl font-semibold tracking-tight text-neutral-950">
          Stories from {BRAND.name}
        </h1>

        <div className="mt-10 grid gap-6 md:grid-cols-3">
          {POSTS.map((post) => (
            <Link
              key={post.title}
              href={post.href}
              className="group flex flex-col justify-between rounded-3xl border border-black/[0.08] bg-white p-6 shadow-xs transition hover:shadow-md"
            >
              <div>
                <div className="flex items-center justify-between text-xs text-neutral-500">
                  <span className="rounded-full bg-[#FAF9F6] px-2.5 py-0.5 font-medium text-neutral-700">{post.category}</span>
                  <span>{post.date}</span>
                </div>
                <h2 className="mt-4 text-lg font-semibold text-neutral-950 group-hover:text-blue-600">
                  {post.title}
                </h2>
                <p className="mt-2 text-sm text-neutral-600">{post.excerpt}</p>
              </div>
              <span className="mt-5 inline-flex items-center gap-1 text-xs font-medium text-neutral-900">
                Read more <ArrowRight className="size-3.5" />
              </span>
            </Link>
          ))}
        </div>
      </main>
    </div>
  );
}
