import type { Metadata } from "next";
import { LegalPageShell } from "@/components/layout/LegalPageShell";
import { MERCHANT_CONTACT } from "@/components/layout/SiteFooter";

export const metadata: Metadata = {
  title: "Terms & Conditions | HYPER AI PLATFORM",
  description: "Terms and Conditions governing use of HYPER AI PLATFORM.",
};

export default function TermsPage() {
  return (
    <LegalPageShell
      title="Terms & Conditions"
      subtitle="Please read these terms carefully before using HYPER AI PLATFORM."
    >
      <section className="space-y-2">
        <h2 className="text-base font-semibold text-neutral-900">1. Acceptance of Terms</h2>
        <p>
          By accessing or using HYPER AI PLATFORM, operated by {MERCHANT_CONTACT.legalName} ({MERCHANT_CONTACT.businessName}),
          you agree to be bound by these Terms &amp; Conditions and all applicable laws.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-semibold text-neutral-900">2. Service Description &amp; Accounts</h2>
        <p>
          HYPER AI PLATFORM provides an AI-powered software generation, preview, code editing, and cloud deployment
          workspace. You are responsible for maintaining the confidentiality of your account credentials and all
          activity under your workspace.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-semibold text-neutral-900">3. Subscriptions, Credits &amp; Payments</h2>
        <p>
          Paid plans and credit top-ups are billed in advance through our authorized payment processors. Plan pricing,
          credit allocations, and rollover rules are displayed on the Pricing page prior to checkout.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-semibold text-neutral-900">4. Acceptable Use &amp; Ownership</h2>
        <p>
          You retain full ownership of the application source code you create and export on the platform. You agree not
          to use the platform to generate malware, phishing sites, or unlawful content, or to abuse rate limits.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-semibold text-neutral-900">5. Contact</h2>
        <p>
          Questions regarding these Terms may be directed to {MERCHANT_CONTACT.legalName} at{" "}
          <a href={`mailto:${MERCHANT_CONTACT.email}`} className="text-blue-600 hover:underline">
            {MERCHANT_CONTACT.email}
          </a>{" "}
          or {MERCHANT_CONTACT.phone}.
        </p>
      </section>
    </LegalPageShell>
  );
}
