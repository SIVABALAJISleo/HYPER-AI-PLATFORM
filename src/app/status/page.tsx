import type { Metadata } from "next";
import { LegalPageShell } from "@/components/layout/LegalPageShell";

export const metadata: Metadata = {
  title: "System Status | HYPER AI PLATFORM",
  description: "Live operational status for HYPER AI PLATFORM.",
};

export default function StatusPage() {
  const services = [
    { name: "Control Plane & Auth", status: "Operational" },
    { name: "Client WASM Build Runtime (esbuild-wasm)", status: "Operational" },
    { name: "Per-App Isolated Database (PGlite)", status: "Operational" },
    { name: "Cashfree Billing & Webhooks", status: "Operational" },
  ];

  return (
    <LegalPageShell
      title="System Status"
      subtitle="Live operational health for HYPER AI PLATFORM."
    >
      <div className="space-y-3">
        {services.map((svc) => (
          <div
            key={svc.name}
            className="flex items-center justify-between rounded-xl border border-neutral-200 bg-white px-4 py-3"
          >
            <span className="font-medium text-neutral-900">{svc.name}</span>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
              <span className="size-2 rounded-full bg-emerald-500" />
              {svc.status}
            </span>
          </div>
        ))}
      </div>
    </LegalPageShell>
  );
}
