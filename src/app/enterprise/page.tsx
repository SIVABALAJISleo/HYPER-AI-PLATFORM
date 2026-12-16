import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Check, Lock, ShieldCheck, Server } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { BRAND } from "@/lib/brand";

export const metadata: Metadata = {
  title: `Enterprise | ${BRAND.name}`,
  description: `Enterprise AI app builder governance, SSO, SCIM, BYOC, and compliance for ${BRAND.name}.`,
};

export default function EnterprisePage() {
  return (
    <div className="min-h-screen bg-[#0B0B0D] text-white">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#0B0B0D]/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-5 sm:px-8">
          <Logo />
          <div className="flex items-center gap-4 text-sm">
            <Link href="/pricing" className="text-neutral-300 hover:text-white">Pricing</Link>
            <Link href="/security" className="text-neutral-300 hover:text-white">Security</Link>
            <Link
              href="/contact"
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white px-4 text-xs font-semibold text-neutral-950 hover:bg-neutral-200"
            >
              Book a demo
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-16 sm:px-8">
        <div className="mx-auto max-w-3xl text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-medium text-neutral-200">
            <ShieldCheck className="size-3.5 text-blue-400" />
            {BRAND.name} Enterprise
          </span>
          <h1 className="mt-5 text-4xl font-semibold tracking-tight text-white sm:text-6xl">
            Build production software at organization scale
          </h1>
          <p className="mt-4 text-base text-neutral-300 sm:text-lg">
            SAML 2.0 SSO, SCIM v2 directory provisioning, Customer-VPC BYOC deployment, and SIEM audit streaming with full source ownership.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/contact"
              className="inline-flex h-11 items-center gap-2 rounded-full bg-white px-6 text-sm font-semibold text-neutral-950 hover:bg-neutral-200"
            >
              Book a demo
              <ArrowRight className="size-4" />
            </Link>
            <Link
              href="/security"
              className="inline-flex h-11 items-center rounded-full border border-white/15 bg-white/5 px-6 text-sm font-medium text-white hover:bg-white/10"
            >
              Open Security Console
            </Link>
          </div>
        </div>

        <div className="mt-16 grid gap-5 md:grid-cols-3">
          {[
            {
              icon: Lock,
              title: "SAML 2.0 & OIDC SSO",
              items: ["PKCE & JWKS verification", "Signed XML assertions", "Domain-based SSO discovery", "Role & workspace mapping"],
            },
            {
              icon: Server,
              title: "Customer-VPC BYOC",
              items: ["AWS & Azure Terraform IaC", "Customer-managed KMS BYOK", "Isolated per-app Postgres", "Zero vendor lock-in"],
            },
            {
              icon: ShieldCheck,
              title: "Governance & Compliance",
              items: ["Action Center publish gates", "OSV reachability CVE triage", "Signed SIEM OCSF streaming", "SOC 2 / ISO 27001 evidence export"],
            },
          ].map((card) => (
            <div key={card.title} className="rounded-3xl border border-white/10 bg-white/[0.04] p-6">
              <card.icon className="size-5 text-blue-400" />
              <h2 className="mt-4 text-lg font-semibold text-white">{card.title}</h2>
              <ul className="mt-4 space-y-2.5 text-sm text-neutral-300">
                {card.items.map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <Check className="mt-0.5 size-4 shrink-0 text-emerald-400" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
