"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, ChevronDown, CreditCard, Gift, Users } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { BRAND } from "@/lib/brand";
import { toast } from "sonner";

type CreditTier = {
  credits: number;
  monthlyPrice: number;
  label: string;
};

const PRO_TIERS: CreditTier[] = [
  { credits: 20, monthlyPrice: 5, label: "20 monthly credits" },
  { credits: 50, monthlyPrice: 12, label: "50 monthly credits" },
  { credits: 100, monthlyPrice: 24, label: "100 monthly credits" },
  { credits: 200, monthlyPrice: 45, label: "200 monthly credits" },
];

const BUSINESS_TIERS: CreditTier[] = [
  { credits: 100, monthlyPrice: 50, label: "100 monthly credits" },
  { credits: 200, monthlyPrice: 95, label: "200 monthly credits" },
  { credits: 400, monthlyPrice: 180, label: "400 monthly credits" },
  { credits: 800, monthlyPrice: 340, label: "800 monthly credits" },
];

const ENTERPRISE_TIERS: CreditTier[] = [
  { credits: 800, monthlyPrice: 680, label: "800 monthly credits" },
  { credits: 1600, monthlyPrice: 1280, label: "1,600 monthly credits" },
  { credits: 3200, monthlyPrice: 2400, label: "3,200 monthly credits" },
];

export default function PricingPage() {
  const [billing, setBilling] = useState<"monthly" | "yearly">("monthly");
  const [proTierIdx, setProTierIdx] = useState(0);
  const [businessTierIdx, setBusinessTierIdx] = useState(0);
  const [enterpriseTierIdx, setEnterpriseTierIdx] = useState(0);
  const [loadingPlan, setLoadingPlan] = useState<string | null>(null);

  const calcPrice = (monthly: number) =>
    billing === "yearly" ? Math.round((monthly * 10) / 12) : monthly;

  const handleCheckout = async (planId: string, credits: number) => {
    setLoadingPlan(planId);
    try {
      const res = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planId,
          credits,
          interval: billing === "yearly" ? "year" : "month",
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        url?: string;
        error?: string;
      } | null;
      if (res.ok && json?.url) {
        window.location.href = json.url;
        return;
      }
      toast.info(
        json?.error || "Add STRIPE_SECRET_KEY in Vercel to enable live checkout."
      );
    } catch {
      toast.error("Unable to start checkout.");
    } finally {
      setLoadingPlan(null);
    }
  };

  const handleBookDemo = () => {
    toast.success("Enterprise demo request received! Our team will reach out shortly.");
  };

  const proTier = PRO_TIERS[proTierIdx];
  const businessTier = BUSINESS_TIERS[businessTierIdx];
  const enterpriseTier = ENTERPRISE_TIERS[enterpriseTierIdx];

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-neutral-950">
      <header className="sticky top-0 z-30 border-b border-black/[0.06] bg-[#FAF9F6]/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-5 sm:px-8">
          <Logo />
          <div className="flex items-center gap-4">
            <Link href="/showcase" className="hidden text-sm text-neutral-600 hover:text-neutral-950 sm:inline">
              Showcase
            </Link>
            <Link href="/enterprise" className="hidden text-sm text-neutral-600 hover:text-neutral-950 md:inline">
              Enterprise
            </Link>
            <Link href="/community" className="hidden text-sm text-neutral-600 hover:text-neutral-950 md:inline">
              Community
            </Link>
            <Link href="/blog" className="hidden text-sm text-neutral-600 hover:text-neutral-950 lg:inline">
              Blog
            </Link>
            <Link href="/changelog" className="hidden text-sm text-neutral-600 hover:text-neutral-950 sm:inline">
              Changelog
            </Link>
            <Link
              href="/"
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-black/10 bg-white px-3.5 text-sm font-medium text-neutral-800 hover:bg-neutral-50"
            >
              <ArrowLeft className="size-3.5" />
              Studio
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-12 sm:px-8">
        {/* Title & Billing Toggle */}
        <div className="mb-9 text-center">
          <h1 className="text-3xl font-semibold tracking-tight text-neutral-950 sm:text-4xl">
            Plans built for fast builders
          </h1>
          <p className="mt-2 text-sm text-neutral-600 sm:text-base">
            Start for free on {BRAND.name}, or scale with monthly and yearly credit plans.
          </p>
          <div className="mt-5 inline-flex items-center rounded-full bg-[#ECEAE4] p-1 text-sm">
            <button
              type="button"
              onClick={() => setBilling("monthly")}
              className={`rounded-full px-4 py-1.5 font-medium transition ${
                billing === "monthly"
                  ? "bg-white text-neutral-950 shadow-xs"
                  : "text-neutral-600 hover:text-neutral-950"
              }`}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setBilling("yearly")}
              className={`flex items-center gap-1.5 rounded-full px-4 py-1.5 font-medium transition ${
                billing === "yearly"
                  ? "bg-white text-neutral-950 shadow-xs"
                  : "text-neutral-600 hover:text-neutral-950"
              }`}
            >
              <span>Yearly</span>
              <span className="text-xs font-semibold text-blue-600">2 months free</span>
            </button>
          </div>
        </div>

        {/* 4 Plan Cards (Free, Pro, Business, Enterprise) */}
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-4">
          {/* Free */}
          <div className="flex flex-col rounded-3xl border border-black/[0.08] bg-white p-6 shadow-xs">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-neutral-950">Free</h2>
            </div>
            <p className="mt-1.5 text-sm text-neutral-600 min-h-[40px]">
              Explore {BRAND.name} and launch your first live projects at zero cost.
            </p>
            <div className="mt-5 flex items-baseline gap-1">
              <span className="text-4xl font-semibold tracking-tight text-neutral-950">$0</span>
              <span className="text-sm text-neutral-500">/ month</span>
            </div>
            <div className="mt-5 min-h-[38px]" />
            <div className="mt-3 text-xs leading-relaxed text-neutral-500 min-h-[42px]">
              <p className="font-medium text-blue-600">5 daily credits</p>
              <p className="mt-0.5">Up to 30 monthly credits included.</p>
            </div>
            <Link
              href="/signup"
              className="mt-5 inline-flex h-10 w-full items-center justify-center rounded-full border border-black/15 bg-white text-sm font-medium text-neutral-950 transition hover:bg-neutral-50"
            >
              Get started
            </Link>
            <div className="mt-5 space-y-2 border-t border-neutral-100 pt-4 text-xs text-neutral-600">
              <div className="flex items-center gap-2">
                <Users className="size-3.5 text-neutral-400" />
                <span>Single workspace</span>
              </div>
              <div className="flex items-center gap-2">
                <Gift className="size-3.5 text-neutral-400" />
                <span>Free starter allowance</span>
              </div>
            </div>
            <div className="mt-5 border-t border-neutral-100 pt-5">
              <p className="text-sm font-medium text-neutral-950">Includes</p>
              <ul className="mt-3 space-y-2.5 text-sm text-neutral-600">
                {[
                  "Public showcase projects",
                  "In-browser live preview",
                  "PGlite isolated database",
                  "GitHub export & sync",
                  "Community support",
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2.5">
                    <Check className="mt-0.5 size-4 shrink-0 text-neutral-500" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Pro */}
          <div className="flex flex-col rounded-3xl border border-black/15 bg-white p-6 shadow-xl ring-1 ring-black/[0.06]">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-neutral-950">Pro</h2>
              <span className="rounded-full bg-neutral-950 px-2.5 py-0.5 text-[10px] font-semibold text-white">
                Popular
              </span>
            </div>
            <p className="mt-1.5 text-sm text-neutral-600 min-h-[40px]">
              Designed for fast-moving teams building together in real time.
            </p>

            <div className="mt-5 flex items-baseline gap-2">
              {billing === "yearly" && (
                <span className="text-lg text-neutral-400 line-through">${proTier.monthlyPrice}</span>
              )}
              <span className="text-4xl font-semibold tracking-tight text-neutral-950">
                ${calcPrice(proTier.monthlyPrice)}
              </span>
              <span className="text-sm text-neutral-500">/ month</span>
            </div>

            <div className="relative mt-5">
              <select
                aria-label="Pro monthly credits"
                value={proTierIdx}
                onChange={(e) => setProTierIdx(Number(e.target.value))}
                className="w-full appearance-none rounded-lg border border-neutral-200 bg-white px-3 py-2 pr-8 text-sm text-neutral-800 focus:border-violet-500 focus:outline-none"
              >
                {PRO_TIERS.map((t, idx) => (
                  <option key={t.credits} value={idx}>
                    {t.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-neutral-400" />
            </div>

            <div className="mt-3 text-xs leading-relaxed text-neutral-500">
              <p className="font-medium text-violet-600">+ 5 build credits every day</p>
              <p className="mt-0.5">
                That&apos;s <span className="font-medium text-violet-600">150 more</span> in a 30-day month, on top of your monthly credits.
              </p>
            </div>

            <button
              type="button"
              disabled={loadingPlan === "pro"}
              onClick={() => handleCheckout("pro", proTier.credits)}
              className="mt-5 h-10 w-full rounded-full bg-neutral-950 text-sm font-medium text-white transition hover:bg-neutral-800 disabled:opacity-60"
            >
              {loadingPlan === "pro" ? "Starting..." : "Get started"}
            </button>

            <div className="mt-5 space-y-2 border-t border-neutral-100 pt-4 text-xs text-neutral-600">
              <div className="flex items-center gap-2">
                <Users className="size-3.5 text-neutral-400" />
                <span>Unlimited users</span>
              </div>
              <div className="flex items-center gap-2">
                <Gift className="size-3.5 text-neutral-400" />
                <span>Free grants</span>
              </div>
            </div>

            <div className="mt-5 border-t border-neutral-100 pt-5">
              <p className="text-sm font-medium text-neutral-900">Everything in Free, plus</p>
              <ul className="mt-3 space-y-2.5 text-sm text-neutral-600">
                {[
                  `${proTier.credits} Pro credits`,
                  "5 build credits every day, all month",
                  "Credit rollovers",
                  "On-demand credit top-ups",
                  "Unlimited hyper.app domains",
                  "Custom domains",
                  "User roles & permissions",
                  "Per-member credit limits",
                  `Remove the ${BRAND.wordmarkTitle} badge`,
                  "Email support",
                  "Design systems",
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2.5">
                    <Check className="mt-0.5 size-4 shrink-0 text-neutral-500" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Business */}
          <div className="flex flex-col rounded-3xl border border-black/[0.08] bg-white p-6 shadow-xs">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-neutral-950">Business</h2>
            </div>
            <p className="mt-1.5 text-sm text-neutral-600 min-h-[40px]">
              Advanced controls and power features for growing departments.
            </p>

            <div className="mt-5 flex items-baseline gap-2">
              {billing === "yearly" && (
                <span className="text-lg text-neutral-400 line-through">${businessTier.monthlyPrice}</span>
              )}
              <span className="text-4xl font-semibold tracking-tight text-neutral-950">
                ${calcPrice(businessTier.monthlyPrice)}
              </span>
              <span className="text-sm text-neutral-500">/ month</span>
            </div>

            <div className="relative mt-5">
              <select
                aria-label="Business monthly credits"
                value={businessTierIdx}
                onChange={(e) => setBusinessTierIdx(Number(e.target.value))}
                className="w-full appearance-none rounded-lg border border-neutral-200 bg-white px-3 py-2 pr-8 text-sm text-neutral-800 focus:border-violet-500 focus:outline-none"
              >
                {BUSINESS_TIERS.map((t, idx) => (
                  <option key={t.credits} value={idx}>
                    {t.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-neutral-400" />
            </div>

            <div className="mt-3 min-h-[42px]" />

            <button
              type="button"
              disabled={loadingPlan === "business"}
              onClick={() => handleCheckout("business", businessTier.credits)}
              className="mt-5 h-10 w-full rounded-full border border-black/15 bg-white text-sm font-medium text-neutral-950 transition hover:bg-neutral-50 disabled:opacity-60"
            >
              {loadingPlan === "business" ? "Starting..." : "Get started"}
            </button>

            <div className="mt-5 space-y-2 border-t border-neutral-100 pt-4 text-xs text-neutral-600">
              <div className="flex items-center gap-2">
                <Users className="size-3.5 text-neutral-400" />
                <span>Unlimited users</span>
              </div>
              <div className="flex items-center gap-2">
                <Gift className="size-3.5 text-neutral-400" />
                <span>Free grants</span>
              </div>
            </div>

            <div className="mt-5 border-t border-neutral-100 pt-5">
              <p className="text-sm font-medium text-neutral-900">Everything in Pro, plus</p>
              <ul className="mt-3 space-y-2.5 text-sm text-neutral-600">
                {[
                  `${businessTier.credits} Business credits`,
                  "Team workspace",
                  "Role-based access",
                  "Workspace publish",
                  "SSO",
                  "Security center",
                  "Design templates",
                  "Priority support",
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2.5">
                    <Check className="mt-0.5 size-4 shrink-0 text-neutral-500" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Enterprise */}
          <div className="flex flex-col rounded-3xl border border-black/[0.08] bg-white p-6 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-semibold text-neutral-950">Enterprise</h2>
              <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-[10px] font-semibold tracking-wide text-blue-700">
                ADD-ONS AVAILABLE
              </span>
            </div>
            <p className="mt-1.5 text-sm text-neutral-600 min-h-[40px]">
              Built for large orgs needing flexibility, scale, and governance.
            </p>

            <div className="mt-5 flex items-baseline gap-2">
              {billing === "yearly" && (
                <span className="text-lg text-neutral-400 line-through">${enterpriseTier.monthlyPrice}</span>
              )}
              <span className="text-4xl font-semibold tracking-tight text-neutral-950">
                ${calcPrice(enterpriseTier.monthlyPrice)}
              </span>
              <span className="text-sm text-neutral-500">/ month</span>
            </div>

            <div className="relative mt-5">
              <select
                aria-label="Enterprise monthly credits"
                value={enterpriseTierIdx}
                onChange={(e) => setEnterpriseTierIdx(Number(e.target.value))}
                className="w-full appearance-none rounded-lg border border-neutral-200 bg-white px-3 py-2 pr-8 text-sm text-neutral-800 focus:border-violet-500 focus:outline-none"
              >
                {ENTERPRISE_TIERS.map((t, idx) => (
                  <option key={t.credits} value={idx}>
                    {t.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-neutral-400" />
            </div>

            <div className="mt-3 min-h-[42px]" />

            <div className="mt-5 space-y-2">
              <button
                type="button"
                disabled={loadingPlan === "enterprise"}
                onClick={() => handleCheckout("enterprise", enterpriseTier.credits)}
                className="h-10 w-full rounded-full border border-black/15 bg-white text-sm font-medium text-neutral-950 transition hover:bg-neutral-50 disabled:opacity-60"
              >
                {loadingPlan === "enterprise" ? "Starting..." : "Get started"}
              </button>
              <button
                type="button"
                onClick={handleBookDemo}
                className="h-10 w-full rounded-full border border-black/10 bg-[#FAF9F6] text-sm font-medium text-neutral-800 transition hover:bg-neutral-100"
              >
                Book a demo
              </button>
            </div>

            <div className="mt-5 space-y-2 border-t border-neutral-100 pt-4 text-xs text-neutral-600">
              <div className="flex items-center gap-2">
                <Users className="size-3.5 text-neutral-400" />
                <span>Unlimited users</span>
              </div>
              <div className="flex items-center gap-2">
                <CreditCard className="size-3.5 text-neutral-400" />
                <span>Volume based pricing</span>
              </div>
            </div>

            <div className="mt-5 border-t border-neutral-100 pt-5">
              <p className="text-sm font-medium text-neutral-900">Everything in Business, plus</p>
              <ul className="mt-3 space-y-2.5 text-sm text-neutral-600">
                {[
                  "Audit logs",
                  "Restrict who publishes and invites",
                  "Auto-retire inactive apps",
                  "Scheduled deep security scans",
                  "Sensitive data detection and control",
                  "Design systems (advanced)",
                  "Git sync data residency",
                  "GitHub Enterprise, cloud or self-hosted",
                  "Private npm registry",
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2.5">
                    <Check className="mt-0.5 size-4 shrink-0 text-neutral-500" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>

        {/* Enterprise Add-Ons */}
        <section className="mt-6 rounded-2xl border border-neutral-200 bg-white p-6 shadow-xs">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-4">
            <div>
              <h3 className="text-lg font-semibold text-neutral-900">Enterprise Add-Ons</h3>
              <p className="mt-1.5 text-sm text-neutral-600">
                Available on Enterprise plans with a custom contract.
              </p>
              <button
                type="button"
                onClick={handleBookDemo}
                className="mt-4 h-9 rounded-lg border border-neutral-200 bg-neutral-50 px-4 text-sm font-medium text-neutral-800 transition hover:bg-neutral-100"
              >
                Book a demo
              </button>
            </div>

            <div className="rounded-xl border border-neutral-200 p-4">
              <p className="text-[11px] font-semibold tracking-wider text-neutral-500 uppercase">
                Security &amp; IT
              </p>
              <ul className="mt-3 space-y-2.5 text-sm text-neutral-700">
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 size-4 shrink-0 text-neutral-500" />
                  <span>Security questionnaire support</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 size-4 shrink-0 text-neutral-500" />
                  <span>Directory sync (SCIM)</span>
                </li>
              </ul>
            </div>

            <div className="rounded-xl border border-neutral-200 p-4">
              <p className="text-[11px] font-semibold tracking-wider text-neutral-500 uppercase">
                Expert Services
              </p>
              <ul className="mt-3 space-y-2.5 text-sm text-neutral-700">
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 size-4 shrink-0 text-neutral-500" />
                  <span>Structured onboarding and architecture review</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 size-4 shrink-0 text-neutral-500" />
                  <span>Access to forward deployed engineer</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 size-4 shrink-0 text-neutral-500" />
                  <span>Custom connector development</span>
                </li>
              </ul>
            </div>

            <div className="rounded-xl border border-neutral-200 p-4">
              <p className="text-[11px] font-semibold tracking-wider text-neutral-500 uppercase">
                Support &amp; Billing
              </p>
              <ul className="mt-3 space-y-2.5 text-sm text-neutral-700">
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 size-4 shrink-0 text-neutral-500" />
                  <span>Priority support SLAs</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 size-4 shrink-0 text-neutral-500" />
                  <span>Dedicated customer success manager</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 size-4 shrink-0 text-neutral-500" />
                  <span>Invoice billing</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 size-4 shrink-0 text-neutral-500" />
                  <span>Credit volume discounts</span>
                </li>
              </ul>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
