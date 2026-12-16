import type { Metadata } from "next";
import { LegalPageShell } from "@/components/layout/LegalPageShell";
import { MERCHANT_CONTACT } from "@/components/layout/SiteFooter";

export const metadata: Metadata = {
  title: "Refund & Cancellation Policy | HYPER AI PLATFORM",
  description: "Cancellation and Refund Policy for HYPER AI PLATFORM.",
};

export default function RefundPage() {
  return (
    <LegalPageShell
      title="Refund & Cancellation Policy"
      subtitle="Clear guidelines for subscription cancellations, duplicate charges, and credit refunds."
    >
      <section className="space-y-2">
        <h2 className="text-base font-semibold text-neutral-900">1. Subscription Cancellations</h2>
        <p>
          You may cancel your monthly or annual subscription at any time before the next renewal date. Cancellations
          stop future recurring charges while keeping your remaining active period and credits available until period end.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-semibold text-neutral-900">2. Eligible Refunds</h2>
        <p>
          Full refunds are issued for duplicate payments, accidental double billing, or failed credit deliveries where
          credits were not provisioned to your account.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-semibold text-neutral-900">3. Processing Timeline</h2>
        <p>
          Approved refunds are processed within 5–7 business days back to the original payment method used at checkout.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-semibold text-neutral-900">4. Requesting a Refund</h2>
        <p>
          To request a cancellation or refund, contact {MERCHANT_CONTACT.legalName} at{" "}
          <a href={`mailto:${MERCHANT_CONTACT.email}`} className="text-blue-600 hover:underline">
            {MERCHANT_CONTACT.email}
          </a>{" "}
          or {MERCHANT_CONTACT.phone} with your account email and payment reference ID.
        </p>
      </section>
    </LegalPageShell>
  );
}
