"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, Sparkles, Zap } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { BRAND } from "@/lib/brand";
import { toast } from "sonner";

const PLANS = [
  {
    id: "starter",
    name: "Starter",
    monthly: 0,
    annual: 0,
    credits: "5 starter credits",
    description: "Explore HYPER AI PLATFORM and build your first apps.",
    features: ["5 free credits on sign-up", "Access to 102+ HYPER templates", "Live preview & code editor", "Community showcase access"],
    cta: "Start free",
    href: "/signup",
  },
  {
    id: "pro",
    name: "Pro",
    monthly: 19,
    annual: 15,
    credits: "200 credits / month",
    description: "For builders shipping production apps with fast multi-model AI.",
    features: ["200 monthly build credits", "All 6 AI engines (Gemini, Claude, GPT, Groq, Mistral, OpenRouter)", "Priority edge builds & PostgreSQL persistence", "Custom domains & source export"],
    cta: "Upgrade to Pro",
    popular: true,
  },
  {
    id: "scale",
    name: "Scale",
    monthly: 49,
    annual: 39,
    credits: "1,000 credits / month",
    description: "For teams & agencies running high-volume AI app generation.",
    features: ["1,000 monthly build credits", "Dedicated rate-limit headroom", "Admin console & audit logs", "Priority support"],
    cta: "Upgrade to Scale",
  },
];

export default function PricingPage() {
  const [annual, setAnnual] = useState(true);
  const [loadingPlan, setLoadingPlan] = useState<string | null>(null);

  const handleCheckout = async (planId: string) => {
    setLoadingPlan(planId);
    try {
      const res = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId, interval: annual ? "year" : "month" }),
      });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; url?: string; error?: string } | null;
      if (res.ok && json?.url) {
        window.location.href = json.url;
        return;
      }
      toast.info(json?.error || "Add STRIPE_SECRET_KEY in Vercel to enable live checkout.");
    } catch {
      toast.error("Unable to start checkout.");
    } finally {
      setLoadingPlan(null);
    }
  };

  return (
    <div className="min-h-screen bg-surface-1 text-ink">
      <header className="border-b border-hairline bg-surface-2/80 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5 sm:px-8">
          <Logo />
          <div className="flex items-center gap-3">
            <Link href="/showcase" className="text-sm text-ink-2 hover:text-ink">Showcase</Link>
            <Link href="/changelog" className="text-sm text-ink-2 hover:text-ink">Changelog</Link>
            <Link
              href="/"
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-hairline bg-surface-2 px-3.5 text-sm font-medium text-ink-2 hover:bg-muted hover:text-ink"
            >
              <ArrowLeft className="size-4" />
              Studio
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-14 sm:px-8">
        <div className="text-center max-w-2xl mx-auto">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-brand/10 px-3 py-1 text-xs font-medium text-brand">
            <Sparkles className="size-3.5" />
            {BRAND.name} Pricing
          </span>
          <h1 className="mt-3 text-3xl font-semibold tracking-display text-ink sm:text-5xl">
            Simple plans for every builder
          </h1>
          <p className="mt-3 text-base text-ink-2">
            Start free with 5 credits, or upgrade for high-volume builds across Gemini, Claude, OpenAI, and Groq.
          </p>

          <div className="mt-6 inline-flex items-center gap-2 rounded-full border border-hairline bg-surface-2 p-1 text-xs">
            <button
              type="button"
              onClick={() => setAnnual(false)}
              className={`rounded-full px-3.5 py-1.5 font-medium transition-colors ${!annual ? "bg-primary text-primary-foreground" : "text-ink-2"}`}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setAnnual(true)}
              className={`rounded-full px-3.5 py-1.5 font-medium transition-colors ${annual ? "bg-primary text-primary-foreground" : "text-ink-2"}`}
            >
              Annual (Save 20%)
            </button>
          </div>
        </div>

        <div className="mt-12 grid gap-6 lg:grid-cols-3">
          {PLANS.map((plan) => {
            const price = annual ? plan.annual : plan.monthly;
            return (
              <div
                key={plan.id}
                className={`bb-hairline relative flex flex-col justify-between rounded-3xl bg-surface-2 p-7 shadow-xs ${
                  plan.popular ? "ring-2 ring-brand" : ""
                }`}
              >
                {plan.popular && (
                  <span className="absolute -top-3 left-6 inline-flex items-center gap-1 rounded-full bg-brand px-3 py-0.5 text-[11px] font-semibold text-white">
                    <Zap className="size-3" /> Most Popular
                  </span>
                )}
                <div>
                  <h2 className="text-lg font-semibold text-ink">{plan.name}</h2>
                  <p className="mt-1 text-xs text-ink-3">{plan.description}</p>
                  <div className="mt-5 flex items-baseline gap-1">
                    <span className="text-4xl font-bold tracking-tight text-ink">${price}</span>
                    <span className="text-xs text-ink-3">/ month</span>
                  </div>
                  <p className="mt-1 text-xs font-medium text-brand">{plan.credits}</p>
                  <ul className="mt-6 space-y-2.5 text-sm text-ink-2">
                    {plan.features.map((f) => (
                      <li key={f} className="flex items-start gap-2">
                        <Check className="size-4 shrink-0 text-emerald-500 mt-0.5" />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {plan.href ? (
                  <Link
                    href={plan.href}
                    className="mt-8 inline-flex h-10 w-full items-center justify-center rounded-xl border border-hairline bg-surface-base text-sm font-medium text-ink transition-colors hover:bg-muted"
                  >
                    {plan.cta}
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleCheckout(plan.id)}
                    disabled={loadingPlan === plan.id}
                    className="mt-8 inline-flex h-10 w-full items-center justify-center rounded-xl bg-primary text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
                  >
                    {loadingPlan === plan.id ? "Redirecting…" : plan.cta}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </main>
    </div>
  );
}
