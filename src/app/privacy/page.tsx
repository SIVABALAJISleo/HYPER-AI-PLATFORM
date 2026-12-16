import type { Metadata } from "next";
import { LegalPageShell } from "@/components/layout/LegalPageShell";
import { MERCHANT_CONTACT } from "@/components/layout/SiteFooter";

export const metadata: Metadata = {
  title: "Privacy Policy | HYPER AI PLATFORM",
  description: "Privacy Policy for HYPER AI PLATFORM.",
};

export default function PrivacyPage() {
  return (
    <LegalPageShell
      title="Privacy Policy"
      subtitle="How HYPER AI PLATFORM collects, uses, and protects your information."
    >
      <section className="space-y-2">
        <h2 className="text-base font-semibold text-neutral-900">1. Data Controller</h2>
        <p>
          HYPER AI PLATFORM is operated by {MERCHANT_CONTACT.legalName} ({MERCHANT_CONTACT.businessName}). We are
          committed to protecting your personal data and respecting your privacy.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-semibold text-neutral-900">2. Information We Collect</h2>
        <p>
          We collect account information you provide (such as your name, email address, and workspace settings),
          project prompts and generated code stored in your workspace, and payment metadata processed securely through
          our authorized payment partners.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-semibold text-neutral-900">3. How We Use Information</h2>
        <p>
          Your data is used strictly to operate, maintain, and secure HYPER AI PLATFORM, deliver AI generation and
          cloud hosting services, process billing, and provide customer support. We never sell your personal data.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-semibold text-neutral-900">4. Security &amp; Retention</h2>
        <p>
          We apply encryption in transit and at rest, role-based access controls, and continuous security monitoring
          to safeguard your projects and account credentials.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-semibold text-neutral-900">5. Contact</h2>
        <p>
          For privacy requests or questions, contact {MERCHANT_CONTACT.legalName} at{" "}
          <a href={`mailto:${MERCHANT_CONTACT.email}`} className="text-blue-600 hover:underline">
            {MERCHANT_CONTACT.email}
          </a>{" "}
          or {MERCHANT_CONTACT.phone}.
        </p>
      </section>
    </LegalPageShell>
  );
}
