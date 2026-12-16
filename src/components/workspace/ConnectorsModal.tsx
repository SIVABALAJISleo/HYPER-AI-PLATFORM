"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Check, Cpu, CreditCard, Globe, Mail, Search, ShieldCheck, Sparkles, TrendingUp, Briefcase, X } from "lucide-react";
import { STORAGE_PREFIX } from "@/lib/brand";
import { McpClientRegistry } from "@/lib/mcp/client-registry";

export { McpClientRegistry };

type ConnectorCategory = "all" | "enabled" | "security" | "grow" | "sell" | "communicate" | "work" | "ai";

interface ConnectorItem {
  id: string;
  name: string;
  description: string;
  category: Exclude<ConnectorCategory, "all" | "enabled">;
  badge: string;
  promptSnippet: string;
}

const CONNECTORS: ConnectorItem[] = [
  { id: "neon-db", name: "HYPER Database (Postgres)", description: "Store and query your app's relational data with Drizzle ORM", category: "work", badge: "DB", promptSnippet: "Use PostgreSQL with Drizzle ORM for persistent data storage." },
  { id: "hyper-auth", name: "HYPER Auth", description: "Sign users in and manage accounts & sessions securely", category: "work", badge: "Auth", promptSnippet: "Include email/password authentication and protected user sessions." },
  { id: "ai-gateway", name: "HYPER AI Gateway", description: "Generate text, code, and structured data with Gemini, Groq & Mistral", category: "ai", badge: "AI", promptSnippet: "Integrate AI text/structured generation via server API routes." },
  { id: "stripe", name: "Stripe", description: "Accept one-time payments, subscriptions, and checkout flows", category: "sell", badge: "Pay", promptSnippet: "Add Stripe Checkout and subscription billing support." },
  { id: "shopify", name: "Shopify", description: "Connect products, variants, and storefront inventory", category: "sell", badge: "Shop", promptSnippet: "Integrate Shopify storefront product catalog and cart." },
  { id: "paypal", name: "PayPal", description: "Accept PayPal checkouts and capture orders", category: "sell", badge: "Pay", promptSnippet: "Add PayPal checkout payment option." },
  { id: "resend", name: "Resend", description: "Send transactional emails and verification notifications", category: "communicate", badge: "Mail", promptSnippet: "Send transactional confirmation emails using Resend." },
  { id: "slack", name: "Slack", description: "Send channel notifications and workflow alerts", category: "communicate", badge: "Chat", promptSnippet: "Post real-time webhook notifications to Slack." },
  { id: "twilio", name: "Twilio", description: "Send SMS alerts and OTP verification codes", category: "communicate", badge: "SMS", promptSnippet: "Integrate Twilio SMS notifications for bookings and alerts." },
  { id: "ga4", name: "Google Analytics", description: "Track page views, funnel events, and conversions", category: "grow", badge: "SEO", promptSnippet: "Add Google Analytics event tracking and conversion metrics." },
  { id: "posthog", name: "PostHog", description: "Product analytics, feature flags, and session insights", category: "grow", badge: "Data", promptSnippet: "Integrate PostHog product analytics and event tracking." },
  { id: "firecrawl", name: "Firecrawl", description: "Scrape web pages and extract structured markdown", category: "ai", badge: "Web", promptSnippet: "Add web scraping and URL content extraction." },
  { id: "aikido-ai", name: "Aikido AI", description: "Dynamic penetration testing & automated SOC 2 / ISO 27001 readiness checks", category: "security", badge: "Sec", promptSnippet: "Enforce Aikido AI security headers, CSRF checks, and SOC 2 audit logging across routes." },
  { id: "wiz-security", name: "Wiz Cloud & Code", description: "SCA/SAST dependency & secret scanning with SARIF compliance exports", category: "security", badge: "Wiz", promptSnippet: "Include hardened dependency lockfiles, strict session checks, and SARIF-clean secret handling." },
];

const ENABLED_KEY = `${STORAGE_PREFIX}:enabled-connectors`;

interface ConnectorsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUseConnector: (snippet: string) => void;
}

export function ConnectorsModal({ open, onOpenChange, onUseConnector }: ConnectorsModalProps) {
  const [category, setCategory] = useState<ConnectorCategory>("all");
  const [search, setSearch] = useState("");
  const [enabledIds, setEnabledIds] = useState<Set<string>>(() => {
    if (typeof window === "undefined") return new Set(["neon-db", "hyper-auth", "ai-gateway"]);
    try {
      const raw = localStorage.getItem(ENABLED_KEY);
      return raw ? new Set(JSON.parse(raw) as string[]) : new Set(["neon-db", "hyper-auth", "ai-gateway"]);
    } catch {
      return new Set(["neon-db", "hyper-auth", "ai-gateway"]);
    }
  });

  const toggleConnector = (id: string) => {
    setEnabledIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        localStorage.setItem(ENABLED_KEY, JSON.stringify([...next]));
      } catch {}
      return next;
    });
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return CONNECTORS.filter((c) => {
      if (category === "enabled" && !enabledIds.has(c.id)) return false;
      if (category !== "all" && category !== "enabled" && c.category !== category) return false;
      if (!q) return true;
      return c.name.toLowerCase().includes(q) || c.description.toLowerCase().includes(q);
    });
  }, [category, search, enabledIds]);

  const navItems: { id: ConnectorCategory; label: string; icon: React.ComponentType<{ className?: string }>; count?: number }[] = [
    { id: "all", label: "All connectors", icon: Globe },
    { id: "enabled", label: "Enabled", icon: Check, count: enabledIds.size },
    { id: "security", label: "Security", icon: ShieldCheck },
    { id: "grow", label: "Grow", icon: TrendingUp },
    { id: "sell", label: "Sell", icon: CreditCard },
    { id: "communicate", label: "Communicate", icon: Mail },
    { id: "work", label: "Work", icon: Briefcase },
    { id: "ai", label: "AI", icon: Cpu },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[92vw] max-w-4xl sm:max-w-4xl p-0 overflow-hidden rounded-3xl">
        <div className="flex h-[75vh] max-h-[640px] flex-col sm:flex-row">
          {/* Left rail */}
          <aside className="w-full sm:w-52 shrink-0 border-b sm:border-b-0 sm:border-r border-hairline bg-muted/40 p-3 space-y-1">
            <DialogHeader className="px-2 pb-2">
              <DialogTitle className="text-sm font-semibold text-ink">Connectors</DialogTitle>
            </DialogHeader>
            <div className="flex sm:flex-col gap-1 overflow-x-auto">
              {navItems.map((item) => {
                const active = category === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setCategory(item.id)}
                    className={`flex items-center justify-between rounded-xl px-2.5 py-2 text-xs whitespace-nowrap transition-colors ${
                      active ? "bg-surface-2 font-semibold text-ink shadow-2xs" : "text-ink-2 hover:bg-muted/70 hover:text-ink"
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <item.icon className="size-3.5 text-ink-3" />
                      {item.label}
                    </span>
                    {typeof item.count === "number" && (
                      <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] text-ink-3">{item.count}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Main grid */}
          <div className="flex-1 flex flex-col min-w-0 bg-surface-2">
            <div className="flex items-center gap-2 border-b border-hairline px-5 py-3.5">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-ink-4" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search connectors (e.g. Stripe, Wiz, Aikido, Postgres)..."
                  className="bb-hairline h-9 w-full rounded-full bg-surface-base pl-9 pr-8 text-xs text-ink outline-none placeholder:text-ink-4 focus:ring-2 focus:ring-brand/30"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-4 hover:text-ink-2"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                {filtered.map((c) => {
                  const isEnabled = enabledIds.has(c.id);
                  return (
                    <div
                      key={c.id}
                      className="bb-hairline flex flex-col justify-between rounded-2xl bg-surface-base/60 p-3.5 transition-colors hover:bg-surface-base"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-xl bg-surface-2 border border-hairline text-[11px] font-bold text-brand overflow-hidden">
                            <img
                              src={`https://cdn.simpleicons.org/${c.id === "hyper-db" ? "postgresql" : c.id === "hyper-auth" ? "auth0" : c.id === "hyper-ai" ? "googlegemini" : c.id}`}
                              alt={c.name}
                              className="size-4 object-contain"
                              onError={(e) => {
                                e.currentTarget.style.display = "none";
                              }}
                            />
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <h4 className="truncate text-xs font-semibold text-ink">{c.name}</h4>
                              {isEnabled && <span className="size-1.5 rounded-full bg-emerald-500" title="Enabled" />}
                            </div>
                            <p className="mt-0.5 line-clamp-2 text-[11px] text-ink-3">{c.description}</p>
                          </div>
                        </div>
                      </div>
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => toggleConnector(c.id)}
                          className={`whitespace-nowrap rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                            isEnabled ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "bg-muted text-ink-2 hover:text-ink"
                          }`}
                        >
                          {isEnabled ? "Enabled" : "Enable"}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onUseConnector(c.promptSnippet);
                            onOpenChange(false);
                          }}
                          className="inline-flex whitespace-nowrap items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground hover:opacity-90"
                        >
                          <Sparkles className="size-3" />
                          Add to prompt
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-hairline pt-3">
                <span className="text-[11px] text-ink-4">Enterprise OAuth, BYOC KMS &amp; SIEM managed in Security Console</span>
                <Link href="/security?tab=integrations" onClick={() => onOpenChange(false)} className="text-xs font-medium text-brand hover:underline">
                  Configure Aikido / Wiz →
                </Link>
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
