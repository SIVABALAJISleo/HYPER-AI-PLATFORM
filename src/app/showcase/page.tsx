"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, GitFork, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Logo } from "@/components/brand/Logo";
import { HyperTemplatesGrid, type HyperTemplate } from "@/components/workspace/HyperTemplatesGrid";
import { BRAND } from "@/lib/brand";

interface CommunityProject {
  projectId: string;
  title: string;
  description: string;
  category: string;
  previewImageUrl: string | null;
  remixCount: number;
  authorName: string;
  createdAt: string;
}

export default function ShowcasePage() {
  const router = useRouter();
  const [communityApps, setCommunityApps] = useState<CommunityProject[]>([]);
  const [loadingCommunity, setLoadingCommunity] = useState(true);
  const [remixingProjectId, setRemixingProjectId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/showcase", { cache: "no-store" });
        const json = (await res.json().catch(() => null)) as {
          ok?: boolean;
          data?: CommunityProject[];
        } | null;
        if (!cancelled && res.ok && json?.ok && Array.isArray(json.data)) {
          setCommunityApps(json.data);
        }
      } finally {
        if (!cancelled) setLoadingCommunity(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleRemixCommunity = async (sourceProjectId: string) => {
    if (remixingProjectId) return;
    setRemixingProjectId(sourceProjectId);
    try {
      const res = await fetch("/api/showcase/remix", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sourceProjectId }),
      });
      if (res.status === 401) {
        router.push("/login?next=/showcase");
        return;
      }
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        data?: { projectId?: string };
        error?: string;
      } | null;
      if (!res.ok || !json?.ok || !json.data?.projectId) {
        toast.error(json?.error || "Could not remix project.");
        return;
      }
      toast.success("Cloned into your workspace!");
      router.push(`/project/${encodeURIComponent(json.data.projectId)}`);
    } catch {
      toast.error("Unable to remix project right now.");
    } finally {
      setRemixingProjectId(null);
    }
  };

  const handleSelectTemplate = async (tpl: HyperTemplate) => {
    if (remixingProjectId) return;
    setRemixingProjectId(tpl.id);
    try {
      const res = await fetch("/api/showcase/remix", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ templateId: tpl.id }),
      });
      if (res.status === 401) {
        router.push(`/?prompt=${encodeURIComponent(tpl.prompt)}`);
        return;
      }
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        data?: { projectId?: string };
        error?: string;
      } | null;
      if (!res.ok || !json?.ok || !json.data?.projectId) {
        toast.error(json?.error || "Could not start remix.");
        return;
      }
      toast.success(`Launching "${tpl.title}" in ${BRAND.studioName}…`);
      router.push(`/project/${encodeURIComponent(json.data.projectId)}`);
    } catch {
      router.push(`/?prompt=${encodeURIComponent(tpl.prompt)}`);
    } finally {
      setRemixingProjectId(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-neutral-950">
      <header className="sticky top-0 z-30 border-b border-black/[0.06] bg-[#FAF9F6]/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-5 sm:px-8">
          <Logo />
          <div className="flex items-center gap-4">
            <Link href="/enterprise" className="hidden text-sm text-neutral-600 hover:text-neutral-950 md:inline">
              Enterprise
            </Link>
            <Link href="/community" className="hidden text-sm text-neutral-600 hover:text-neutral-950 md:inline">
              Community
            </Link>
            <Link href="/blog" className="hidden text-sm text-neutral-600 hover:text-neutral-950 lg:inline">
              Blog
            </Link>
            <Link href="/pricing" className="text-sm text-neutral-600 hover:text-neutral-950">
              Pricing
            </Link>
            <Link
              href="/"
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-black/10 bg-white px-3.5 text-sm font-medium text-neutral-800 hover:bg-neutral-50"
            >
              <ArrowLeft className="size-4" />
              Back to Studio
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-12 sm:px-8 space-y-12">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-brand/10 px-3 py-1 text-xs font-medium text-brand">
            <Sparkles className="size-3.5" />
            {BRAND.name} Showcase
          </span>
          <h1 className="mt-3 text-3xl font-semibold tracking-display text-ink sm:text-4xl">
            Community Showcase &amp; Remix Gallery
          </h1>
          <p className="mt-2 max-w-2xl text-base text-ink-2">
            Explore live apps published with {BRAND.studioName} and remix any community project or template directly into your workspace in one click.
          </p>
        </div>

        {/* Live Community Apps */}
        {(loadingCommunity || communityApps.length > 0) && (
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-ink">Published by the Community</h2>
              <span className="text-xs text-ink-3">{communityApps.length} live apps</span>
            </div>

            {loadingCommunity ? (
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="bb-hairline h-44 animate-pulse rounded-2xl bg-surface-2" />
                ))}
              </div>
            ) : (
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {communityApps.map((item) => {
                  const busy = remixingProjectId === item.projectId;
                  return (
                    <div
                      key={item.projectId}
                      className="bb-hairline flex flex-col justify-between rounded-2xl bg-surface-2 p-5 shadow-xs"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex rounded-full bg-brand/10 px-2.5 py-0.5 text-[11px] font-medium text-brand">
                            {item.category}
                          </span>
                          <span className="inline-flex items-center gap-1 text-[11px] text-ink-3">
                            <GitFork className="size-3" />
                            {item.remixCount} remixes
                          </span>
                        </div>
                        <h3 className="mt-3 text-base font-semibold text-ink truncate">
                          {item.title}
                        </h3>
                        <p className="mt-1 line-clamp-2 text-sm text-ink-3">{item.description}</p>
                        <p className="mt-2 text-xs text-ink-4">by {item.authorName}</p>
                      </div>

                      <div className="mt-5 flex items-center justify-between gap-2 border-t border-hairline pt-3">
                        <button
                          type="button"
                          disabled={Boolean(remixingProjectId)}
                          onClick={() => void handleRemixCommunity(item.projectId)}
                          className="inline-flex h-8 items-center gap-1.5 rounded-full bg-primary px-3.5 text-xs font-semibold text-white transition hover:opacity-90 disabled:opacity-60"
                        >
                          {busy ? (
                            <Loader2 className="size-3.5 animate-spin" />
                          ) : (
                            <GitFork className="size-3.5" />
                          )}
                          {busy ? "Cloning…" : "Remix in HYPER"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* 102+ Templates with One-Click Remix */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-ink">Ready-to-Remix Starter Templates</h2>
          </div>
          <HyperTemplatesGrid
            onSelectTemplate={(tpl) => void handleSelectTemplate(tpl)}
            showRemixButton
          />
        </section>
      </main>
    </div>
  );
}
