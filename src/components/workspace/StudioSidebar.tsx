"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ChevronDown,
  Clock,
  Cpu,
  ExternalLink,
  FolderKanban,
  LayoutTemplate,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
  Plug,
  PlusSquare,
  Search,
  Settings,
  Shield,
  Sparkles,
  UserPlus,
  X,
  Zap,
} from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { authClient } from "@/lib/auth-client";
import { BRAND } from "@/lib/brand";
import { loadLocalProjectSnapshot, saveLocalProjectSnapshot } from "@/lib/local-first/idb-store";
import { computeSyncDelta } from "@/lib/local-first/sync-engine";

export { loadLocalProjectSnapshot, saveLocalProjectSnapshot, computeSyncDelta };
import type { VcaasProjectSummary } from "@/lib/vcaas-types";

export type StudioTab = "all" | "recent" | "pinned" | "templates";

interface AccountSummary {
  role: string;
  creditsBalance: number;
  initial: string;
}

interface StudioSidebarProps {
  projects: VcaasProjectSummary[];
  pinnedIds: Set<string>;
  activeTab: StudioTab;
  activeEngineLabel: string;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onSelectTab: (tab: StudioTab) => void;
  onOpenConnectors: () => void;
  onNewApp: () => void;
  onSearchFocus: () => void;
  onOpenProject: (projectId: string) => void;
}

export function StudioSidebar({
  projects,
  pinnedIds,
  activeTab,
  activeEngineLabel,
  mobileOpen,
  onCloseMobile,
  onSelectTab,
  onOpenConnectors,
  onNewApp,
  onSearchFocus,
  onOpenProject,
}: StudioSidebarProps) {
  const router = useRouter();
  const [account, setAccount] = useState<AccountSummary | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [avatarMenuOpen, setAvatarMenuOpen] = useState(false);
  const [avatarSubmenu, setAvatarSubmenu] = useState<"none" | "appearance" | "support" | "docs">("none");
  const [themeMode, setThemeMode] = useState<"system" | "light" | "dark">("system");
  const [signingOut, setSigningOut] = useState(false);

  const applyTheme = (mode: "system" | "light" | "dark") => {
    setThemeMode(mode);
    if (typeof document === "undefined") return;
    const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches;
    const isDark = mode === "dark" || (mode === "system" && prefersDark);
    document.documentElement.classList.toggle("dark", isDark);
  };

  useEffect(() => {
    let active = true;
    fetch("/api/account/me", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!active || !json?.ok || !json?.data) return;
        const rawLabel = String(json.data.name || json.data.email || "H").trim();
        setAccount({
          role: json.data.role || "user",
          creditsBalance: Number(json.data.creditsBalance ?? 0),
          initial: rawLabel.charAt(0).toUpperCase() || "H",
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await authClient.signOut({});
    } finally {
      router.push("/login");
      router.refresh();
    }
  };

  const pinnedProjects = projects.filter((p) => pinnedIds.has(p.projectId));
  const recentProjects = projects.slice(0, 6);
  const creditDenominator = account?.role === "admin" ? 1000 : 5;
  const creditPercent = account
    ? Math.min(100, Math.max(0, Math.round((account.creditsBalance / creditDenominator) * 100)))
    : 0;

  const content = (
    <div className="flex h-full flex-col justify-between bg-surface-2 px-3 py-4 text-ink">
      <div className="space-y-4">
        {/* Top brand + collapse/close */}
        <div className={`flex items-center ${collapsed ? "justify-center" : "justify-between px-1.5"}`}>
          {!collapsed && <Logo />}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="hidden lg:inline-flex size-7 items-center justify-center rounded-lg text-ink-3 hover:bg-muted hover:text-ink"
          >
            {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
          </button>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close sidebar"
            className="inline-flex size-7 items-center justify-center rounded-lg text-ink-3 hover:bg-muted lg:hidden"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Studio switcher */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setSwitcherOpen((o) => !o)}
            className={`bb-hairline flex w-full items-center rounded-xl bg-surface-base/70 py-2 text-left text-sm font-medium text-ink transition-colors hover:bg-muted/70 ${collapsed ? "justify-center px-0" : "justify-between px-2.5"}`}
          >
            <span className="flex items-center gap-2 truncate">
              <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-brand text-xs font-bold text-white">
                H
              </span>
              {!collapsed && <span className="truncate">{BRAND.studioName}</span>}
            </span>
            {!collapsed && <ChevronDown className={`size-4 shrink-0 text-ink-3 transition-transform ${switcherOpen ? "rotate-180" : ""}`} />}
          </button>

          {switcherOpen && (
            <div className="bb-hairline absolute left-0 top-full z-50 mt-1.5 w-64 rounded-2xl bg-surface-2 p-3 shadow-xl">
              <div className="flex items-center gap-2.5 pb-2.5">
                <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand text-sm font-bold text-white">
                  H
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink">{BRAND.studioName}</p>
                  <p className="text-[11px] text-ink-3 capitalize">{account?.role === "admin" ? "Pro · Admin" : "Free · 1 member"}</p>
                </div>
              </div>

              <div className="space-y-1.5 pb-2.5 border-b border-hairline">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(`${window.location.origin}/signup`);
                    setSwitcherOpen(false);
                  }}
                  className="bb-hairline flex w-full items-center justify-center gap-1.5 rounded-xl bg-surface-base py-1.5 text-xs font-medium text-ink hover:bg-muted"
                >
                  <UserPlus className="size-3.5 text-ink-3" />
                  Invite members
                </button>
                <Link
                  href={account?.role === "admin" ? "/admin" : "/pricing"}
                  onClick={() => {
                    setSwitcherOpen(false);
                    onCloseMobile();
                  }}
                  className="bb-hairline flex w-full items-center justify-center gap-1.5 rounded-xl bg-surface-base py-1.5 text-xs font-medium text-ink hover:bg-muted"
                >
                  <Settings className="size-3.5 text-ink-3" />
                  Workspace settings
                </Link>
              </div>

              {account && (
                <div className="py-2.5 border-b border-hairline">
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="font-medium text-ink">Credits ({account.creditsBalance.toFixed(2)})</span>
                    <Link
                      href="/pricing"
                      onClick={() => setSwitcherOpen(false)}
                      className="font-semibold text-brand hover:underline"
                    >
                      Upgrade
                    </Link>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${creditPercent}%` }} />
                  </div>
                </div>
              )}

              <div className="py-2 border-b border-hairline space-y-1">
                <p className="px-1 text-[10px] font-medium uppercase tracking-wider text-ink-4">Workspaces</p>
                <div className="flex items-center justify-between rounded-xl bg-muted/70 px-2 py-1.5 text-xs font-medium text-ink">
                  <span className="flex items-center gap-2 truncate">
                    <span className="inline-flex size-5 shrink-0 items-center justify-center rounded bg-brand text-[10px] font-bold text-white">H</span>
                    <span className="truncate">{BRAND.studioName}</span>
                  </span>
                  <span className="text-brand">✓</span>
                </div>
              </div>

              <div className="pt-2 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 text-xs font-medium text-ink">
                  <Zap className="size-3.5 text-brand" />
                  Turn Pro
                </span>
                <Link
                  href="/pricing"
                  onClick={() => {
                    setSwitcherOpen(false);
                    onCloseMobile();
                  }}
                  className="rounded-lg bg-brand/15 px-2.5 py-1 text-[11px] font-semibold text-brand hover:bg-brand/25"
                >
                  Upgrade
                </Link>
              </div>
            </div>
          )}
        </div>

        {/* Primary Navigation */}
        <nav className="space-y-0.5 text-sm">
          <button
            type="button"
            title="New App"
            onClick={() => {
              onNewApp();
              onCloseMobile();
            }}
            className={`flex w-full items-center rounded-xl py-2 font-medium text-ink bg-muted/80 hover:bg-muted transition-colors ${collapsed ? "justify-center px-0" : "gap-2.5 px-2.5"}`}
          >
            <PlusSquare className="size-4 shrink-0 text-ink-2" />
            {!collapsed && <span>New App</span>}
          </button>
          <button
            type="button"
            title="Search"
            onClick={() => {
              onSearchFocus();
              onCloseMobile();
            }}
            className={`flex w-full items-center rounded-xl py-2 text-ink-2 hover:bg-muted/60 hover:text-ink transition-colors ${collapsed ? "justify-center px-0" : "gap-2.5 px-2.5"}`}
          >
            <Search className="size-4 shrink-0 text-ink-3" />
            {!collapsed && <span>Search</span>}
          </button>
          <button
            type="button"
            title="Projects"
            onClick={() => {
              onSelectTab("all");
              onCloseMobile();
            }}
            className={`flex w-full items-center rounded-xl py-2 transition-colors ${collapsed ? "justify-center px-0" : "gap-2.5 px-2.5"} ${
              activeTab === "all" ? "bg-muted/60 font-medium text-ink" : "text-ink-2 hover:bg-muted/60 hover:text-ink"
            }`}
          >
            <FolderKanban className="size-4 shrink-0 text-ink-3" />
            {!collapsed && <span>Projects</span>}
          </button>
          <button
            type="button"
            title="Recently viewed"
            onClick={() => {
              onSelectTab("recent");
              onCloseMobile();
            }}
            className={`flex w-full items-center rounded-xl py-2 transition-colors ${collapsed ? "justify-center px-0" : "gap-2.5 px-2.5"} ${
              activeTab === "recent" ? "bg-muted/60 font-medium text-ink" : "text-ink-2 hover:bg-muted/60 hover:text-ink"
            }`}
          >
            <Clock className="size-4 shrink-0 text-ink-3" />
            {!collapsed && <span>Recently viewed</span>}
          </button>
          <button
            type="button"
            onClick={() => {
              onSelectTab("templates");
              onCloseMobile();
            }}
            className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 transition-colors ${
              activeTab === "templates" ? "bg-muted/60 font-medium text-ink" : "text-ink-2 hover:bg-muted/60 hover:text-ink"
            }`}
          >
            <LayoutTemplate className="size-4 text-ink-3" />
            HYPER templates
          </button>
          <button
            type="button"
            onClick={() => {
              onOpenConnectors();
              onCloseMobile();
            }}
            className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-ink-2 hover:bg-muted/60 hover:text-ink transition-colors"
          >
            <Plug className="size-4 text-ink-3" />
            Connectors
          </button>
        </nav>

        {/* Pinned Projects */}
        {pinnedProjects.length > 0 && (
          <div className="pt-1">
            <p className="px-2.5 pb-1.5 text-xs font-medium text-ink-4">Pinned</p>
            <div className="space-y-0.5">
              {pinnedProjects.map((p) => (
                <Link
                  key={p.projectId}
                  href={`/project/${p.projectId}`}
                  onClick={() => {
                    onOpenProject(p.projectId);
                    onCloseMobile();
                  }}
                  className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-ink-2 hover:bg-muted/60 hover:text-ink transition-colors"
                >
                  <Pin className="size-3 shrink-0 text-brand" />
                  <span className="truncate">{p.label || p.projectId}</span>
                </Link>
              ))}
            </div>
          </div>
        )}

        {/* Recent Projects */}
        {recentProjects.length > 0 && (
          <div className="pt-1">
            <p className="px-2.5 pb-1.5 text-xs font-medium text-ink-4">Projects</p>
            <div className="space-y-0.5">
              {recentProjects.map((p) => {
                const initial = (p.label || p.projectId || "H").trim().charAt(0).toUpperCase();
                return (
                  <Link
                    key={p.projectId}
                    href={`/project/${p.projectId}`}
                    onClick={() => {
                      onOpenProject(p.projectId);
                      onCloseMobile();
                    }}
                    className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-ink-2 hover:bg-muted/60 hover:text-ink transition-colors"
                  >
                    <span className="inline-flex size-4 shrink-0 items-center justify-center rounded bg-muted text-[10px] font-semibold text-ink-3">
                      {initial}
                    </span>
                    <span className="truncate">{p.label || p.projectId}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Engine Status Card + User Initial Avatar */}
      <div className="mt-4 space-y-2.5">
        <div className="bb-hairline rounded-2xl bg-gradient-to-br from-brand/10 via-surface-base to-surface-2 p-3">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink">
              <Sparkles className="size-3.5 text-brand" />
              Fast AI Engine
            </span>
            <Cpu className="size-3.5 text-ink-3" />
          </div>
          <p className="mt-1 text-[11px] text-ink-3 truncate">{activeEngineLabel}</p>
        </div>

        <div className="relative flex items-center px-1">
          <button
            type="button"
            onClick={() => {
              setAvatarMenuOpen((o) => !o);
              setAvatarSubmenu("none");
            }}
            title="Account menu"
            aria-label="Account menu"
            className="inline-flex size-8 items-center justify-center rounded-full bg-orange-500 text-xs font-bold text-white shadow-xs transition-transform hover:scale-105"
          >
            {account?.initial || "H"}
          </button>

          {avatarMenuOpen && (
            <div className="bb-hairline absolute bottom-11 left-0 z-50 w-56 max-w-[calc(100vw-2rem)] rounded-2xl bg-surface-2 p-1.5 shadow-xl text-xs">
              <div className="flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 border-b border-hairline mb-1">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-orange-500 text-xs font-bold text-white">
                    {account?.initial || "H"}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-ink">{BRAND.studioName}</p>
                    <p className="truncate text-[11px] text-ink-3 capitalize">{account?.role || "Builder"} account</p>
                  </div>
                </div>
                <Link
                  href="/login"
                  onClick={() => setAvatarMenuOpen(false)}
                  className="shrink-0 text-[11px] font-medium text-brand hover:underline"
                >
                  Switch
                </Link>
              </div>

              <Link
                href="/projects"
                onClick={() => {
                  setAvatarMenuOpen(false);
                  onCloseMobile();
                }}
                className="flex items-center justify-between rounded-xl px-2.5 py-1.5 text-ink-2 hover:bg-muted hover:text-ink"
              >
                <span>Inbox</span>
                <span className="size-1.5 rounded-full bg-red-500" aria-hidden />
              </Link>

              {account?.role === "admin" && (
                <Link
                  href="/admin"
                  onClick={() => {
                    setAvatarMenuOpen(false);
                    onCloseMobile();
                  }}
                  className="flex items-center justify-between rounded-xl px-2.5 py-2 text-ink-2 hover:bg-muted hover:text-ink"
                >
                  <span className="flex items-center gap-2">
                    <Shield className="size-3.5 text-brand" />
                    Account settings
                  </span>
                  <span className="text-[10px] text-ink-4">Admin</span>
                </Link>
              )}

              <button
                type="button"
                onClick={() => setAvatarSubmenu((s) => (s === "appearance" ? "none" : "appearance"))}
                className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-ink-2 hover:bg-muted hover:text-ink"
              >
                <span>Appearance</span>
                <span className="text-[11px] text-ink-4 capitalize">{themeMode} ›</span>
              </button>

              {avatarSubmenu === "appearance" && (
                <div className="mx-2 my-1 rounded-xl bg-muted/60 p-1 space-y-0.5">
                  {(["system", "light", "dark"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => applyTheme(m)}
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 capitalize ${
                        themeMode === m ? "bg-surface-2 font-medium text-ink" : "text-ink-3 hover:text-ink"
                      }`}
                    >
                      <span>{m}</span>
                      {themeMode === m && <span>✓</span>}
                    </button>
                  ))}
                </div>
              )}

              <Link
                href="/contact"
                onClick={() => {
                  setAvatarMenuOpen(false);
                  onCloseMobile();
                }}
                className="flex items-center justify-between rounded-xl px-2.5 py-1.5 text-ink-2 hover:bg-muted hover:text-ink"
              >
                <span>Support</span>
                <span className="text-ink-4">›</span>
              </Link>

              <Link
                href="/docs"
                onClick={() => {
                  setAvatarMenuOpen(false);
                  onCloseMobile();
                }}
                className="flex items-center justify-between rounded-xl px-2.5 py-1.5 text-ink-2 hover:bg-muted hover:text-ink"
              >
                <span>Documentation</span>
                <span className="text-ink-4">›</span>
              </Link>

              <Link
                href="/showcase"
                onClick={() => {
                  setAvatarMenuOpen(false);
                  onCloseMobile();
                }}
                className="flex items-center justify-between rounded-xl px-2.5 py-1.5 text-ink-2 hover:bg-muted hover:text-ink"
              >
                <span>Community</span>
              </Link>

              <Link
                href="/"
                onClick={() => {
                  setAvatarMenuOpen(false);
                  onCloseMobile();
                }}
                className="flex items-center justify-between rounded-xl px-2.5 py-2 text-ink-2 hover:bg-muted hover:text-ink"
              >
                <span>Homepage</span>
              </Link>

              <div className="my-1 border-t border-hairline" />

              <button
                type="button"
                onClick={handleSignOut}
                disabled={signingOut}
                className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 font-medium text-destructive hover:bg-destructive/10 disabled:opacity-50"
              >
                <LogOut className="size-3.5" />
                Log out
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <aside className={`hidden lg:block lg:shrink-0 lg:border-r lg:border-hairline lg:sticky lg:top-0 lg:h-screen lg:overflow-y-auto transition-all duration-200 ${collapsed ? "lg:w-16" : "lg:w-60"}`}>
        {content}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/40 backdrop-blur-xs" onClick={onCloseMobile} />
          <aside className="relative z-10 w-64 max-w-[80vw] h-full overflow-y-auto border-r border-hairline shadow-xl">
            {content}
          </aside>
        </div>
      )}
    </>
  );
}
