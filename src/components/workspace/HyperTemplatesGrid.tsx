"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowUpRight,
  BarChart3,
  Box,
  Calendar,
  Code2,
  Cpu,
  GitFork,
  GraduationCap,
  Layers,
  Loader2,
  Megaphone,
  Search,
  ShoppingBag,
  Sparkles,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import {
  HYPER_TEMPLATES,
  TEMPLATE_CATEGORIES,
  type HyperTemplate,
  type TemplateCategory,
} from "@/lib/hyper-templates";

export { HYPER_TEMPLATES, type HyperTemplate, type TemplateCategory };

const ICON_BY_CATEGORY: Record<
  Exclude<TemplateCategory, "All">,
  React.ComponentType<{ className?: string }>
> = {
  "3D & Spatial": Box,
  "AI & Agents": Cpu,
  "SaaS & Dashboards": BarChart3,
  "E-Commerce": ShoppingBag,
  "Fintech & Web3": Wallet,
  "Booking & Health": Calendar,
  "Marketing & Landing": Megaphone,
  "Developer & DevTools": Code2,
  "Education & Media": GraduationCap,
};

const PAGE_SIZE = 12;

interface HyperTemplatesGridProps {
  onSelectTemplate: (tpl: HyperTemplate) => void;
  showRemixButton?: boolean;
}

export function HyperTemplatesGrid({
  onSelectTemplate,
  showRemixButton = true,
}: HyperTemplatesGridProps) {
  const router = useRouter();
  const [category, setCategory] = useState<TemplateCategory>("All");
  const [query, setQuery] = useState("");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [remixingId, setRemixingId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return HYPER_TEMPLATES.filter((t) => {
      if (category !== "All" && t.category !== category) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.subtitle.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q)
      );
    });
  }, [category, query]);

  const visible = filtered.slice(0, visibleCount);

  const handleRemix = async (e: React.MouseEvent, tpl: HyperTemplate) => {
    e.stopPropagation();
    if (remixingId) return;
    setRemixingId(tpl.id);
    try {
      const res = await fetch("/api/showcase/remix", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ templateId: tpl.id }),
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
        toast.error(json?.error || "Could not remix template.");
        return;
      }
      toast.success(`Remixed "${tpl.title}" into your workspace!`);
      router.push(`/project/${encodeURIComponent(json.data.projectId)}`);
    } catch {
      toast.error("Remix request failed.");
    } finally {
      setRemixingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Category filter + search */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {TEMPLATE_CATEGORIES.map((cat) => {
            const active = category === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  setCategory(cat);
                  setVisibleCount(PAGE_SIZE);
                }}
                className={`rounded-full px-3 py-1 text-xs transition-colors ${
                  active
                    ? "bg-primary text-primary-foreground font-medium"
                    : "bb-hairline bg-surface-base text-ink-2 hover:bg-muted"
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-64 shrink-0">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-ink-4" />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setVisibleCount(PAGE_SIZE);
            }}
            placeholder={`Search ${HYPER_TEMPLATES.length} templates…`}
            className="bb-hairline h-9 w-full rounded-full bg-surface-base pl-9 pr-3 text-xs text-ink outline-none placeholder:text-ink-4 focus:ring-2 focus:ring-brand/30"
          />
        </div>
      </div>

      {/* Grid */}
      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {visible.map((tpl) => {
          const Icon = ICON_BY_CATEGORY[tpl.category];
          const busy = remixingId === tpl.id;
          return (
            <div key={tpl.id} className="group block">
              <div
                role="button"
                tabIndex={0}
                onClick={() => onSelectTemplate(tpl)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectTemplate(tpl);
                  }
                }}
                className={`bb-hairline relative aspect-[16/10] cursor-pointer overflow-hidden rounded-2xl bg-gradient-to-br ${tpl.gradient} p-4 text-white transition-all group-hover:scale-[1.01] group-hover:shadow-card flex flex-col justify-between`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-medium backdrop-blur-xs">
                    <Icon className="size-3" />
                    {tpl.badge}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {showRemixButton && (
                      <button
                        type="button"
                        disabled={Boolean(remixingId)}
                        onClick={(e) => void handleRemix(e, tpl)}
                        className="inline-flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-0.5 text-[10px] font-semibold text-neutral-900 shadow-xs transition hover:bg-white disabled:opacity-60"
                      >
                        {busy ? (
                          <Loader2 className="size-2.5 animate-spin" />
                        ) : (
                          <GitFork className="size-2.5" />
                        )}
                        {busy ? "Creating…" : "Remix in HYPER"}
                      </button>
                    )}
                    <span className="inline-flex items-center gap-1 rounded-full bg-black/50 px-2 py-0.5 text-[10px] font-medium opacity-0 transition-opacity group-hover:opacity-100">
                      <Sparkles className="size-2.5" />
                      Prompt
                      <ArrowUpRight className="size-2.5" />
                    </span>
                  </div>
                </div>

                {/* Miniature UI wireframe */}
                <div className="my-auto rounded-xl border border-white/15 bg-white/5 p-2.5 backdrop-blur-xs space-y-1.5">
                  <div className="flex items-center justify-between">
                    <div className="h-1.5 w-16 rounded-full bg-white/40" />
                    <div className="h-1.5 w-6 rounded-full bg-emerald-400/70" />
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <div className="h-6 rounded bg-white/10" />
                    <div className="h-6 rounded bg-white/10" />
                    <div className="h-6 rounded bg-white/10" />
                  </div>
                </div>

                <div className="text-xs font-semibold truncate">{tpl.title}</div>
              </div>
              <div className="mt-2.5 px-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[14px] font-medium text-ink truncate">{tpl.title}</p>
                  <Layers className="size-3.5 shrink-0 text-ink-4 opacity-0 group-hover:opacity-100 transition-opacity" />
                </div>
                <p className="mt-0.5 line-clamp-1 text-[13px] text-ink-3">{tpl.subtitle}</p>
              </div>
            </div>
          );
        })}
      </div>

      {visible.length < filtered.length && (
        <div className="flex justify-center pt-2">
          <button
            type="button"
            onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
            className="bb-hairline rounded-full bg-surface-base px-5 py-2 text-xs font-medium text-ink transition-colors hover:bg-muted"
          >
            Load more templates ({filtered.length - visible.length} remaining)
          </button>
        </div>
      )}
    </div>
  );
}
