"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Mail, Phone, ShieldCheck } from "lucide-react";
import { BRAND } from "@/lib/brand";

export const MERCHANT_CONTACT = {
  legalName: "SIVABALAJI",
  businessName: "HYPER AI PLATFORM (HYPER TECHNOLOGIES)",
  email: "sivabalajihyper2006@gmail.com",
  phone: "8667214592",
} as const;

export function SiteFooter() {
  const pathname = usePathname();

  // Keep full-bleed IDE workspace uncluttered inside active project views
  if (pathname?.startsWith("/project/")) {
    return null;
  }

  return (
    <footer className="border-t border-hairline bg-surface-2 text-ink-2">
      <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8">
        <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          <div className="space-y-1.5 text-xs">
            <div className="flex items-center gap-2 font-semibold text-ink">
              <ShieldCheck className="size-4 text-brand" aria-hidden />
              <span>{BRAND.name}</span>
              <span className="text-ink-4">·</span>
              <span>Operated by {MERCHANT_CONTACT.legalName}</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-ink-3">
              <a
                href={`mailto:${MERCHANT_CONTACT.email}`}
                className="inline-flex items-center gap-1.5 hover:text-ink"
              >
                <Mail className="size-3.5" aria-hidden />
                <span>{MERCHANT_CONTACT.email}</span>
              </a>
              <a
                href={`tel:${MERCHANT_CONTACT.phone}`}
                className="inline-flex items-center gap-1.5 hover:text-ink"
              >
                <Phone className="size-3.5" aria-hidden />
                <span>{MERCHANT_CONTACT.phone}</span>
              </a>
            </div>
          </div>

          <nav aria-label="Legal and support navigation" className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-medium text-ink-2">
            <Link href="/pricing" className="hover:text-ink hover:underline underline-offset-4">
              Pricing
            </Link>
            <Link href="/contact" className="hover:text-ink hover:underline underline-offset-4">
              Contact Us
            </Link>
            <Link href="/terms" className="hover:text-ink hover:underline underline-offset-4">
              Terms &amp; Conditions
            </Link>
            <Link href="/privacy" className="hover:text-ink hover:underline underline-offset-4">
              Privacy Policy
            </Link>
            <Link href="/refund" className="hover:text-ink hover:underline underline-offset-4">
              Refund &amp; Cancellation Policy
            </Link>
            <Link href="/docs" className="hover:text-ink hover:underline underline-offset-4">
              Docs
            </Link>
          </nav>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-4 text-[11px] text-ink-4">
          <span>
            &copy; {new Date().getFullYear()} {MERCHANT_CONTACT.legalName} &mdash; {MERCHANT_CONTACT.businessName}. All rights reserved.
          </span>
          <span>Secure payments &amp; verified merchant compliance</span>
        </div>
      </div>
    </footer>
  );
}
