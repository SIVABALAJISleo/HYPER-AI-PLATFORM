import React from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { MERCHANT_CONTACT } from "@/components/layout/SiteFooter";

interface LegalPageShellProps {
  title: string;
  subtitle: string;
  lastUpdated?: string;
  children: React.ReactNode;
}

export function LegalPageShell({
  title,
  subtitle,
  lastUpdated = "December 16, 2026",
  children,
}: LegalPageShellProps) {
  return (
    <div className="bg-[#fafafa] text-neutral-900">
      <header className="sticky top-0 z-20 border-b border-neutral-200 bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between px-5 sm:px-8">
          <Logo />
          <nav className="flex items-center gap-4 text-xs font-medium text-neutral-600">
            <Link href="/pricing" className="hover:text-neutral-900">
              Pricing
            </Link>
            <Link href="/contact" className="hover:text-neutral-900">
              Contact
            </Link>
            <Link
              href="/"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-neutral-200 bg-white px-3 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
            >
              <ArrowLeft className="size-3.5" />
              Home
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-5 py-10 sm:px-8">
        <div className="mb-8 border-b border-neutral-200 pb-6">
          <p className="text-xs font-medium uppercase tracking-wider text-neutral-500">
            {MERCHANT_CONTACT.legalName} &middot; {MERCHANT_CONTACT.businessName}
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-neutral-900">
            {title}
          </h1>
          <p className="mt-2 text-sm text-neutral-600">{subtitle}</p>
          <p className="mt-2 text-xs text-neutral-400">Last updated: {lastUpdated}</p>
        </div>

        <article className="space-y-6 rounded-2xl border border-neutral-200 bg-white p-6 text-sm leading-relaxed text-neutral-700 sm:p-8">
          {children}
        </article>
      </main>
    </div>
  );
}
