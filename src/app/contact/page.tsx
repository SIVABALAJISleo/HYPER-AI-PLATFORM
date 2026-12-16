import type { Metadata } from "next";
import { Mail, Phone, Clock, Building2 } from "lucide-react";
import { LegalPageShell } from "@/components/layout/LegalPageShell";
import { MERCHANT_CONTACT } from "@/components/layout/SiteFooter";

export const metadata: Metadata = {
  title: "Contact Us | HYPER AI PLATFORM",
  description: "Official merchant contact details and customer support for HYPER AI PLATFORM.",
};

export default function ContactPage() {
  return (
    <LegalPageShell
      title="Contact Us"
      subtitle="Reach our support and billing team for account assistance, enterprise onboarding, or payment inquiries."
    >
      <section className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-4 space-y-2">
          <div className="flex items-center gap-2 font-semibold text-neutral-900">
            <Building2 className="size-4 text-neutral-600" />
            <span>Merchant &amp; Legal Entity</span>
          </div>
          <p className="text-neutral-700">{MERCHANT_CONTACT.legalName}</p>
          <p className="text-xs text-neutral-500">{MERCHANT_CONTACT.businessName}</p>
        </div>

        <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-4 space-y-2">
          <div className="flex items-center gap-2 font-semibold text-neutral-900">
            <Clock className="size-4 text-neutral-600" />
            <span>Support Hours</span>
          </div>
          <p className="text-neutral-700">Monday – Saturday, 9:00 AM – 7:00 PM IST</p>
          <p className="text-xs text-neutral-500">Typical email response within 24 business hours</p>
        </div>

        <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-4 space-y-2">
          <div className="flex items-center gap-2 font-semibold text-neutral-900">
            <Mail className="size-4 text-neutral-600" />
            <span>Official Support Email</span>
          </div>
          <p>
            <a
              href={`mailto:${MERCHANT_CONTACT.email}`}
              className="font-medium text-blue-600 hover:underline"
            >
              {MERCHANT_CONTACT.email}
            </a>
          </p>
          <p className="text-xs text-neutral-500">Billing, refunds, enterprise SSO, and technical support</p>
        </div>

        <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-4 space-y-2">
          <div className="flex items-center gap-2 font-semibold text-neutral-900">
            <Phone className="size-4 text-neutral-600" />
            <span>Phone / Grievance Contact</span>
          </div>
          <p>
            <a
              href={`tel:${MERCHANT_CONTACT.phone}`}
              className="font-medium text-blue-600 hover:underline"
            >
              {MERCHANT_CONTACT.phone}
            </a>
          </p>
          <p className="text-xs text-neutral-500">Direct phone support during business hours</p>
        </div>
      </section>

      <section className="space-y-2 pt-2">
        <h2 className="text-base font-semibold text-neutral-900">Grievance &amp; Payment Disputes</h2>
        <p>
          For any payment gateway, subscription billing, or refund questions, please include your registered account
          email and transaction reference ID when writing to{" "}
          <a href={`mailto:${MERCHANT_CONTACT.email}`} className="text-blue-600 hover:underline">
            {MERCHANT_CONTACT.email}
          </a>{" "}
          or calling {MERCHANT_CONTACT.phone}.
        </p>
      </section>
    </LegalPageShell>
  );
}
