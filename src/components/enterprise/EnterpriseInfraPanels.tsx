"use client";

import * as React from "react";
import {
  Activity,
  Building2,
  CheckCircle2,
  Cloud,
  Download,
  KeyRound,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { PasswordInput } from "@/components/ui/password-input";

interface OrgSummary {
  id: string;
  name: string;
  slug: string;
  plan: string;
  role: string;
  blockPublicPublishOnPii: boolean;
  blockPublicPublishOnCritical: boolean;
  requireApprovalForPublicPublish: boolean;
  requireApprovalForByocDeploy: boolean;
  enforceSsoAcrossOrg: boolean;
  defaultDataResidency: "global" | "eu";
  workspaceCount: number;
  pendingApprovalsCount: number;
}

interface WorkspaceLite {
  id: string;
  name: string;
  slug: string;
  plan?: string;
}

interface ApprovalRow {
  id: string;
  vcaasProjectId: string;
  requestType: string;
  status: "pending" | "approved" | "rejected";
  reason: string;
  piiCount: number;
  criticalCount: number;
  findingsCount: number;
  reviewNote: string | null;
  createdAt: string;
}

interface SiemRow {
  id: string;
  name: string;
  destination: "aws-s3" | "gcp-chronicle" | "azure-sentinel" | "webhook";
  endpointUrl: string;
  format: "ocsf-1.1" | "ecs-8";
  enabled: boolean;
  eventsDelivered: number;
  lastDeliveredAt: string | null;
  lastStatusCode: number | null;
  lastError: string | null;
  hasAuthHeader: boolean;
  hasSigningSecret: boolean;
}

export function OrgActionCenterPanel({ activeWorkspaceId }: { activeWorkspaceId?: string }) {
  const [loading, setLoading] = React.useState(true);
  const [orgs, setOrgs] = React.useState<OrgSummary[]>([]);
  const [activeOrg, setActiveOrg] = React.useState<OrgSummary | null>(null);
  const [orgWorkspaces, setOrgWorkspaces] = React.useState<WorkspaceLite[]>([]);
  const [allWorkspaces, setAllWorkspaces] = React.useState<WorkspaceLite[]>([]);
  const [approvals, setApprovals] = React.useState<ApprovalRow[]>([]);
  const [siems, setSiems] = React.useState<SiemRow[]>([]);
  const [newOrgName, setNewOrgName] = React.useState("");
  const [assignWsId, setAssignWsId] = React.useState("");
  const [savingPolicy, setSavingPolicy] = React.useState(false);

  const [siemName, setSiemName] = React.useState("AWS Security Lake");
  const [siemDest, setSiemDest] = React.useState<"aws-s3" | "gcp-chronicle" | "azure-sentinel" | "webhook">("aws-s3");
  const [siemUrl, setSiemUrl] = React.useState("");
  const [siemFormat, setSiemFormat] = React.useState<"ocsf-1.1" | "ecs-8">("ocsf-1.1");
  const [siemAuth, setSiemAuth] = React.useState("");
  const [siemSecret, setSiemSecret] = React.useState("");
  const [busyId, setBusyId] = React.useState<string | null>(null);

  const loadData = React.useCallback(async () => {
    setLoading(true);
    try {
      const q = activeWorkspaceId ? `?workspaceId=${encodeURIComponent(activeWorkspaceId)}` : "";
      const [orgRes, actRes] = await Promise.all([
        fetch(`/api/enterprise/organizations${q}`, { cache: "no-store" }),
        fetch(`/api/enterprise/action-center${q}`, { cache: "no-store" }),
      ]);
      const orgJson = (await orgRes.json().catch(() => null)) as {
        ok?: boolean;
        data?: {
          organizations: OrgSummary[];
          activeOrganization: OrgSummary | null;
          orgWorkspaces: WorkspaceLite[];
          allUserWorkspaces: WorkspaceLite[];
        };
      } | null;
      if (orgRes.ok && orgJson?.ok && orgJson.data) {
        setOrgs(orgJson.data.organizations);
        setActiveOrg(orgJson.data.activeOrganization);
        setOrgWorkspaces(orgJson.data.orgWorkspaces);
        setAllWorkspaces(orgJson.data.allUserWorkspaces);
        if (!assignWsId && orgJson.data.allUserWorkspaces[0]) {
          setAssignWsId(orgJson.data.allUserWorkspaces[0].id);
        }
      }
      const actJson = (await actRes.json().catch(() => null)) as {
        ok?: boolean;
        data?: { approvals: ApprovalRow[]; siemStreams: SiemRow[] };
      } | null;
      if (actRes.ok && actJson?.ok && actJson.data) {
        setApprovals(actJson.data.approvals);
        setSiems(actJson.data.siemStreams);
      }
    } finally {
      setLoading(false);
    }
  }, [activeWorkspaceId, assignWsId]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOrgName.trim()) return;
    const res = await fetch("/api/enterprise/organizations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", name: newOrgName.trim(), workspaceId: activeWorkspaceId }),
    });
    if (res.ok) {
      toast.success("Organization created");
      setNewOrgName("");
      await loadData();
    } else {
      const j = (await res.json().catch(() => null)) as { error?: string } | null;
      toast.error(j?.error || "Failed to create organization.");
    }
  };

  const handleAssignWorkspace = async () => {
    if (!activeOrg || !assignWsId) return;
    const res = await fetch("/api/enterprise/organizations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "assignWorkspace", organizationId: activeOrg.id, workspaceId: assignWsId }),
    });
    if (res.ok) {
      toast.success("Workspace linked to organization");
      await loadData();
    } else {
      const j = (await res.json().catch(() => null)) as { error?: string } | null;
      toast.error(j?.error || "Could not link workspace.");
    }
  };

  const handleSavePolicies = async () => {
    if (!activeOrg || savingPolicy) return;
    setSavingPolicy(true);
    try {
      const res = await fetch("/api/enterprise/organizations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "updatePolicies",
          organizationId: activeOrg.id,
          blockPublicPublishOnPii: activeOrg.blockPublicPublishOnPii,
          blockPublicPublishOnCritical: activeOrg.blockPublicPublishOnCritical,
          requireApprovalForPublicPublish: activeOrg.requireApprovalForPublicPublish,
          requireApprovalForByocDeploy: activeOrg.requireApprovalForByocDeploy,
          enforceSsoAcrossOrg: activeOrg.enforceSsoAcrossOrg,
          defaultDataResidency: activeOrg.defaultDataResidency,
        }),
      });
      if (res.ok) {
        toast.success("Organization governance policies saved.");
        await loadData();
      } else {
        const j = (await res.json().catch(() => null)) as { error?: string } | null;
        toast.error(j?.error || "Only Organization admins can update policies.");
      }
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleReviewApproval = async (approvalId: string, decision: "approved" | "rejected") => {
    setBusyId(approvalId);
    try {
      const res = await fetch("/api/enterprise/action-center", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reviewApproval", approvalId, decision }),
      });
      if (res.ok) {
        toast.success(`Request ${decision}`);
        await loadData();
      } else {
        const j = (await res.json().catch(() => null)) as { error?: string } | null;
        toast.error(j?.error || "Review failed.");
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateSiem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!siemUrl.trim()) return;
    const res = await fetch("/api/enterprise/action-center", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "createSiem",
        organizationId: activeOrg?.id,
        workspaceId: activeWorkspaceId,
        name: siemName.trim(),
        destination: siemDest,
        endpointUrl: siemUrl.trim(),
        format: siemFormat,
        authHeader: siemAuth.trim() || undefined,
        signingSecret: siemSecret.trim() || undefined,
      }),
    });
    const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    if (res.ok && j?.ok) {
      toast.success("SIEM stream attached — audit events now stream automatically.");
      setSiemUrl("");
      setSiemAuth("");
      setSiemSecret("");
      await loadData();
    } else {
      toast.error(j?.error || "Failed to add SIEM stream.");
    }
  };

  const handleTestSiem = async (streamId: string) => {
    setBusyId(streamId);
    try {
      const res = await fetch("/api/enterprise/action-center", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "testSiem", streamId }),
      });
      const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; data?: { statusCode?: number } } | null;
      if (res.ok && j?.ok) toast.success(`SIEM test event delivered (HTTP ${j.data?.statusCode ?? 200})`);
      else toast.error(j?.error || "SIEM endpoint did not acknowledge test delivery.");
      await loadData();
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteSiem = async (streamId: string) => {
    await fetch("/api/enterprise/action-center", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "deleteSiem", streamId }),
    });
    await loadData();
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-12 text-xs text-neutral-500">
        <Loader2 className="size-4 animate-spin" /> Loading Organization Action Center…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Multi-Workspace Organization Policies */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-neutral-200 bg-white p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Building2 className="size-4 text-violet-600" />
              <h2 className="text-sm font-semibold">Multi-Workspace Organization Console</h2>
            </div>
            <span className="rounded-full bg-violet-500/10 px-2.5 py-0.5 text-[11px] font-medium text-violet-700">
              {orgs.length} Org{orgs.length === 1 ? "" : "s"} · {orgWorkspaces.length} Linked Workspace{orgWorkspaces.length === 1 ? "" : "s"}
            </span>
          </div>

          {activeOrg && (
            <div className="space-y-3 text-xs">
              <div className="rounded-xl bg-neutral-50 border border-neutral-200 p-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-neutral-900">{activeOrg.name}</p>
                  <p className="text-[11px] text-neutral-500">
                    Slug: {activeOrg.slug} · Role: {activeOrg.role} · Linked: {orgWorkspaces.map((w) => w.name).join(", ") || "None"}
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                {(
                  [
                    ["blockPublicPublishOnPii", "Block public publish if PII exposure detected"],
                    ["blockPublicPublishOnCritical", "Block public publish on Critical security findings"],
                    ["requireApprovalForPublicPublish", "Require Action Center approval for all public publishing"],
                    ["requireApprovalForByocDeploy", "Require Action Center approval for Customer Cloud (BYOC) deploys"],
                    ["enforceSsoAcrossOrg", "Enforce SSO requirement across all org workspaces"],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="flex items-center justify-between rounded-xl border border-neutral-200 px-3 py-2">
                    <span>{label}</span>
                    <input
                      type="checkbox"
                      checked={Boolean(activeOrg[key])}
                      onChange={(e) => setActiveOrg({ ...activeOrg, [key]: e.target.checked })}
                      className="size-4 accent-violet-600"
                    />
                  </label>
                ))}
              </div>

              <Button type="button" size="sm" disabled={savingPolicy} onClick={() => void handleSavePolicies()}>
                {savingPolicy ? "Saving…" : "Save Org Governance Policies"}
              </Button>
            </div>
          )}

          <div className="border-t border-neutral-200 pt-3 grid gap-2 sm:grid-cols-2 text-xs">
            <form onSubmit={handleCreateOrg} className="flex gap-1.5">
              <input
                type="text"
                value={newOrgName}
                onChange={(e) => setNewOrgName(e.target.value)}
                placeholder="New organization name"
                className="h-8 flex-1 rounded-lg border border-neutral-200 px-2.5"
              />
              <Button type="submit" size="sm" variant="outline" className="h-8">
                <Plus className="size-3.5" />
              </Button>
            </form>
            <div className="flex gap-1.5">
              <select
                value={assignWsId}
                onChange={(e) => setAssignWsId(e.target.value)}
                className="h-8 flex-1 rounded-lg border border-neutral-200 px-2"
              >
                {allWorkspaces.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
              <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => void handleAssignWorkspace()}>
                Link WS
              </Button>
            </div>
          </div>
        </section>

        {/* Action Center Approvals */}
        <section className="rounded-2xl border border-neutral-200 bg-white p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldAlert className="size-4 text-amber-600" />
              <h2 className="text-sm font-semibold">Organization Action Center (Approvals)</h2>
            </div>
            <span className="rounded-full bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-medium text-amber-800">
              {approvals.filter((a) => a.status === "pending").length} Pending
            </span>
          </div>

          <div className="space-y-2 max-h-80 overflow-y-auto">
            {approvals.length === 0 ? (
              <p className="text-xs text-neutral-500">
                No policy gate triggers or approval requests queued. Public publishes with PII/Critical findings appear here automatically.
              </p>
            ) : (
              approvals.map((a) => (
                <div key={a.id} className="rounded-xl border border-neutral-200 p-3 text-xs space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-neutral-900">
                      {a.vcaasProjectId} · {a.requestType}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        a.status === "approved"
                          ? "bg-emerald-500/10 text-emerald-700"
                          : a.status === "rejected"
                          ? "bg-rose-500/10 text-rose-700"
                          : "bg-amber-500/10 text-amber-800"
                      }`}
                    >
                      {a.status}
                    </span>
                  </div>
                  <p className="text-neutral-600">{a.reason}</p>
                  <div className="flex items-center justify-between text-[11px] text-neutral-500">
                    <span>
                      PII: {a.piiCount} · Critical: {a.criticalCount} · Total: {a.findingsCount}
                    </span>
                    {a.status === "pending" && (
                      <div className="flex gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busyId === a.id}
                          className="h-7 gap-1 text-emerald-700"
                          onClick={() => void handleReviewApproval(a.id, "approved")}
                        >
                          <CheckCircle2 className="size-3" /> Approve
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busyId === a.id}
                          className="h-7 gap-1 text-rose-700"
                          onClick={() => void handleReviewApproval(a.id, "rejected")}
                        >
                          <XCircle className="size-3" /> Reject
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Automated SIEM Audit-Log Streaming */}
      <section className="rounded-2xl border border-neutral-200 bg-white p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Activity className="size-4 text-blue-600" />
          <h2 className="text-sm font-semibold">Automated SIEM Audit-Log Streaming (AWS / GCP / Azure)</h2>
        </div>

        <form onSubmit={handleCreateSiem} className="grid gap-2.5 sm:grid-cols-6 text-xs">
          <input
            type="text"
            value={siemName}
            onChange={(e) => setSiemName(e.target.value)}
            placeholder="Stream name"
            className="h-9 rounded-lg border border-neutral-200 px-2.5 sm:col-span-1"
          />
          <select
            value={siemDest}
            onChange={(e) => setSiemDest(e.target.value as typeof siemDest)}
            className="h-9 rounded-lg border border-neutral-200 px-2 sm:col-span-1"
          >
            <option value="aws-s3">AWS S3 / Security Lake</option>
            <option value="azure-sentinel">Azure Sentinel</option>
            <option value="gcp-chronicle">GCP Chronicle</option>
            <option value="webhook">HTTPS SIEM Webhook</option>
          </select>
          <select
            value={siemFormat}
            onChange={(e) => setSiemFormat(e.target.value as typeof siemFormat)}
            className="h-9 rounded-lg border border-neutral-200 px-2 sm:col-span-1"
          >
            <option value="ocsf-1.1">OCSF 1.1</option>
            <option value="ecs-8">Elastic ECS 8</option>
          </select>
          <input
            type="url"
            value={siemUrl}
            onChange={(e) => setSiemUrl(e.target.value)}
            placeholder="https://siem-ingest.example.com/events"
            required
            className="h-9 rounded-lg border border-neutral-200 px-2.5 sm:col-span-2"
          />
          <Button type="submit" className="h-9 gap-1.5 sm:col-span-1">
            <Plus className="size-3.5" /> Add Stream
          </Button>
          <div className="sm:col-span-3">
            <PasswordInput
              value={siemAuth}
              onChange={(e) => setSiemAuth(e.target.value)}
              placeholder="Optional Bearer Auth Header"
              className="h-9 rounded-lg border-neutral-200 px-2.5 text-xs shadow-none"
            />
          </div>
          <div className="sm:col-span-3">
            <PasswordInput
              value={siemSecret}
              onChange={(e) => setSiemSecret(e.target.value)}
              placeholder="Optional HMAC-SHA256 Signing Secret"
              className="h-9 rounded-lg border-neutral-200 px-2.5 text-xs shadow-none"
            />
          </div>
        </form>

        <div className="space-y-2">
          {siems.length === 0 ? (
            <p className="text-xs text-neutral-500">No SIEM destinations configured yet.</p>
          ) : (
            siems.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-neutral-200 px-3 py-2 text-xs">
                <div>
                  <p className="font-semibold text-neutral-900">
                    {s.name} · <span className="font-mono text-[11px]">{s.destination}</span> ({s.format})
                  </p>
                  <p className="text-[11px] text-neutral-500">
                    {s.endpointUrl} · Delivered: {s.eventsDelivered}
                    {s.lastStatusCode ? ` · Last HTTP ${s.lastStatusCode}` : ""}
                    {s.lastError ? ` · Error: ${s.lastError}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busyId === s.id}
                    onClick={() => void handleTestSiem(s.id)}
                    className="h-7 gap-1"
                  >
                    <Send className="size-3" /> Test Delivery
                  </Button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteSiem(s.id)}
                    className="text-neutral-400 hover:text-rose-600 p-1"
                    title="Delete SIEM stream"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}

export function ByocKmsPanel({ activeWorkspaceId }: { activeWorkspaceId?: string }) {
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [testing, setTesting] = React.useState(false);

  const [cloudProvider, setCloudProvider] = React.useState<"hyper-managed" | "aws-byoc" | "azure-byoc" | "gcp-byoc">("hyper-managed");
  const [deployMode, setDeployMode] = React.useState<"managed" | "byoc-sandbox-and-prod" | "byoc-prod-only">("managed");
  const [region, setRegion] = React.useState("us-east-1");
  const [vpcOrVnetId, setVpcOrVnetId] = React.useState("");
  const [subnetsText, setSubnetsText] = React.useState("");
  const [cidrText, setCidrText] = React.useState("");
  const [privateEndpointUrl, setPrivateEndpointUrl] = React.useState("");
  const [byocWebhookUrl, setByocWebhookUrl] = React.useState("");
  const [byocWebhookSecret, setByocWebhookSecret] = React.useState("");

  const [kmsProvider, setKmsProvider] = React.useState<"platform-default" | "aws-kms" | "azure-key-vault" | "gcp-kms">("platform-default");
  const [kmsKeyId, setKmsKeyId] = React.useState("");
  const [iamRole, setIamRole] = React.useState("");
  const [kmsStatus, setKmsStatus] = React.useState("unverified");
  const [kmsDigest, setKmsDigest] = React.useState("");
  const [envelopeOk, setEnvelopeOk] = React.useState(false);

  React.useEffect(() => {
    let active = true;
    void (async () => {
      setLoading(true);
      const q = activeWorkspaceId ? `?workspaceId=${encodeURIComponent(activeWorkspaceId)}` : "";
      const res = await fetch(`/api/enterprise/cloud-kms${q}`, { cache: "no-store" });
      const j = (await res.json().catch(() => null)) as {
        ok?: boolean;
        data?: {
          cloudProvider: typeof cloudProvider;
          deployMode: typeof deployMode;
          region: string;
          vpcOrVnetId: string;
          subnetIds: string[];
          cidrAllowlist: string[];
          privateEndpointUrl: string;
          byocRunnerWebhookUrl: string;
          kmsProvider: typeof kmsProvider;
          kmsKeyIdentifier: string;
          iamRoleOrTenantId: string;
          kmsKeyStatus: string;
          kmsKeyDigest: string;
          envelopeTestOk: boolean;
        };
      } | null;
      if (active && res.ok && j?.ok && j.data) {
        setCloudProvider(j.data.cloudProvider);
        setDeployMode(j.data.deployMode);
        setRegion(j.data.region || "us-east-1");
        setVpcOrVnetId(j.data.vpcOrVnetId || "");
        setSubnetsText((j.data.subnetIds || []).join(", "));
        setCidrText((j.data.cidrAllowlist || []).join(", "));
        setPrivateEndpointUrl(j.data.privateEndpointUrl || "");
        setByocWebhookUrl(j.data.byocRunnerWebhookUrl || "");
        setKmsProvider(j.data.kmsProvider);
        setKmsKeyId(j.data.kmsKeyIdentifier || "");
        setIamRole(j.data.iamRoleOrTenantId || "");
        setKmsStatus(j.data.kmsKeyStatus || "unverified");
        setKmsDigest(j.data.kmsKeyDigest || "");
        setEnvelopeOk(Boolean(j.data.envelopeTestOk));
      }
      if (active) setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [activeWorkspaceId]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await fetch("/api/enterprise/cloud-kms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save",
          workspaceId: activeWorkspaceId,
          cloudProvider,
          deployMode,
          region,
          vpcOrVnetId,
          subnetIds: subnetsText.split(",").map((s) => s.trim()).filter(Boolean),
          cidrAllowlist: cidrText.split(",").map((s) => s.trim()).filter(Boolean),
          privateEndpointUrl,
          byocRunnerWebhookUrl: byocWebhookUrl,
          byocWebhookSecret: byocWebhookSecret || undefined,
          kmsProvider,
          kmsKeyIdentifier: kmsKeyId,
          iamRoleOrTenantId: iamRole,
        }),
      });
      const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; data?: { kmsKeyStatus: string; kmsKeyDigest: string; envelopeTestOk: boolean } } | null;
      if (!res.ok || !j?.ok) {
        toast.error(j?.error || "Failed to save Customer Cloud / KMS configuration.");
        return;
      }
      setKmsStatus(j.data?.kmsKeyStatus ?? "verified");
      setKmsDigest(j.data?.kmsKeyDigest ?? "");
      setEnvelopeOk(Boolean(j.data?.envelopeTestOk));
      setByocWebhookSecret("");
      toast.success("Customer Cloud (BYOC) & KMS configuration saved and verified.");
    } finally {
      setSaving(false);
    }
  };

  const handleVerifyKms = async () => {
    setTesting(true);
    try {
      const res = await fetch("/api/enterprise/cloud-kms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "verifyKms",
          workspaceId: activeWorkspaceId,
          kmsProvider,
          kmsKeyIdentifier: kmsKeyId,
          iamRoleOrTenantId: iamRole,
        }),
      });
      const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; data?: { digest?: string } } | null;
      if (!res.ok || !j?.ok) {
        toast.error(j?.error || "KMS verification failed.");
        return;
      }
      setKmsStatus("verified");
      setKmsDigest(j.data?.digest || kmsDigest);
      setEnvelopeOk(true);
      toast.success(`KMS AES-256-GCM envelope verified (digest ${j.data?.digest})`);
    } finally {
      setTesting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-12 text-xs text-neutral-500">
        <Loader2 className="size-4 animate-spin" /> Loading Cloud (BYOC) &amp; KMS profile…
      </div>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="rounded-2xl border border-neutral-200 bg-white p-5 space-y-4 text-xs">
        <div className="flex items-center gap-2">
          <Cloud className="size-4 text-sky-600" />
          <h2 className="text-sm font-semibold">Deploy in Customer Cloud (BYOC VPC / VNet)</h2>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="block font-medium text-neutral-700 mb-1">Cloud Target</label>
            <select
              value={cloudProvider}
              onChange={(e) => setCloudProvider(e.target.value as typeof cloudProvider)}
              className="h-9 w-full rounded-lg border border-neutral-200 px-2.5"
            >
              <option value="hyper-managed">HYPER Managed Cloud</option>
              <option value="aws-byoc">AWS BYOC (Customer VPC)</option>
              <option value="azure-byoc">Azure BYOC (Customer VNet)</option>
              <option value="gcp-byoc">GCP BYOC (Private VPC)</option>
            </select>
          </div>
          <div>
            <label className="block font-medium text-neutral-700 mb-1">Execution Mode</label>
            <select
              value={deployMode}
              onChange={(e) => setDeployMode(e.target.value as typeof deployMode)}
              className="h-9 w-full rounded-lg border border-neutral-200 px-2.5"
            >
              <option value="managed">Standard Managed</option>
              <option value="byoc-prod-only">Published Apps in Customer Cloud</option>
              <option value="byoc-sandbox-and-prod">Sandboxes, DB &amp; Published Apps in VPC</option>
            </select>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="block font-medium text-neutral-700 mb-1">Region</label>
            <input type="text" value={region} onChange={(e) => setRegion(e.target.value)} className="h-9 w-full rounded-lg border border-neutral-200 px-2.5" />
          </div>
          <div>
            <label className="block font-medium text-neutral-700 mb-1">VPC / VNet ID</label>
            <input
              type="text"
              value={vpcOrVnetId}
              onChange={(e) => setVpcOrVnetId(e.target.value)}
              placeholder="vpc-0a1b2c3d4e5f67890 or vnet-prod"
              className="h-9 w-full rounded-lg border border-neutral-200 px-2.5 font-mono"
            />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="block font-medium text-neutral-700 mb-1">Private Subnet IDs</label>
            <input
              type="text"
              value={subnetsText}
              onChange={(e) => setSubnetsText(e.target.value)}
              placeholder="subnet-aaa111, subnet-bbb222"
              className="h-9 w-full rounded-lg border border-neutral-200 px-2.5 font-mono"
            />
          </div>
          <div>
            <label className="block font-medium text-neutral-700 mb-1">Egress / Admin CIDR Allowlist</label>
            <input
              type="text"
              value={cidrText}
              onChange={(e) => setCidrText(e.target.value)}
              placeholder="10.20.0.0/16"
              className="h-9 w-full rounded-lg border border-neutral-200 px-2.5 font-mono"
            />
          </div>
        </div>

        <div>
          <label className="block font-medium text-neutral-700 mb-1">BYOC Deploy Runner Webhook (HMAC Signed)</label>
          <input
            type="url"
            value={byocWebhookUrl}
            onChange={(e) => setByocWebhookUrl(e.target.value)}
            placeholder="https://runner.internal.company.com/hyper-deploy"
            className="h-9 w-full rounded-lg border border-neutral-200 px-2.5"
          />
        </div>
        <div>
          <label className="block font-medium text-neutral-700 mb-1">Runner Webhook Signing Secret</label>
          <PasswordInput
            value={byocWebhookSecret}
            onChange={(e) => setByocWebhookSecret(e.target.value)}
            placeholder="Leave blank to keep existing secret"
            className="h-9 w-full rounded-lg border-neutral-200 px-2.5 text-xs shadow-none"
          />
        </div>
      </section>

      <section className="rounded-2xl border border-neutral-200 bg-white p-5 space-y-4 text-xs">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Lock className="size-4 text-emerald-600" />
            <h2 className="text-sm font-semibold">Bring Your Own Key (BYOK / Customer KMS)</h2>
          </div>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase ${
              kmsStatus === "verified" ? "bg-emerald-500/10 text-emerald-700" : "bg-neutral-100 text-neutral-600"
            }`}
          >
            {kmsStatus} {envelopeOk ? "· AES-256-GCM OK" : ""}
          </span>
        </div>

        <div>
          <label className="block font-medium text-neutral-700 mb-1">KMS Provider</label>
          <select
            value={kmsProvider}
            onChange={(e) => setKmsProvider(e.target.value as typeof kmsProvider)}
            className="h-9 w-full rounded-lg border border-neutral-200 px-2.5"
          >
            <option value="platform-default">Platform-Managed AES-256-GCM</option>
            <option value="aws-kms">AWS KMS (ARN)</option>
            <option value="azure-key-vault">Azure Key Vault (Key URI)</option>
            <option value="gcp-kms">GCP Cloud KMS Resource Path</option>
          </select>
        </div>

        <div>
          <label className="block font-medium text-neutral-700 mb-1">KMS Key ARN / Resource URI</label>
          <input
            type="text"
            value={kmsKeyId}
            onChange={(e) => setKmsKeyId(e.target.value)}
            placeholder="arn:aws:kms:us-east-1:123456789012:key/1234abcd-..."
            className="h-9 w-full rounded-lg border border-neutral-200 px-2.5 font-mono"
          />
        </div>

        <div>
          <label className="block font-medium text-neutral-700 mb-1">IAM Role ARN / Azure Tenant ID</label>
          <input
            type="text"
            value={iamRole}
            onChange={(e) => setIamRole(e.target.value)}
            placeholder="arn:aws:iam::123456789012:role/HyperByocKmsRole"
            className="h-9 w-full rounded-lg border border-neutral-200 px-2.5 font-mono"
          />
        </div>

        {kmsDigest && (
          <p className="rounded-lg bg-neutral-50 border border-neutral-200 px-3 py-2 font-mono text-[11px] text-neutral-700">
            Active Key Fingerprint: {kmsDigest}
          </p>
        )}

        <div className="flex flex-wrap gap-2 pt-2">
          <Button type="button" disabled={saving} onClick={() => void handleSave()}>
            {saving ? "Saving…" : "Save Cloud & KMS Profile"}
          </Button>
          <Button type="button" variant="outline" disabled={testing} onClick={() => void handleVerifyKms()} className="gap-1.5">
            <KeyRound className="size-3.5" />
            {testing ? "Testing…" : "Run Envelope Encryption Test"}
          </Button>
        </div>
      </section>
    </div>
  );
}

interface VendorIntegrationRow {
  vendor: "aikido" | "wiz";
  authMode: "oauth2" | "api-token";
  oauthTokenUrl: string;
  clientId: string;
  hasSecret: boolean;
  externalTenantOrRepoId: string;
  lastSyncStatus: string;
  lastSyncAt: string | null;
  lastFindingsCount: number;
  complianceArtifactsJson?: {
    frameworks?: string[];
    controls?: { controlId: string; framework: string; title: string; status: string; evidence: string }[];
    sarif?: Record<string, unknown>;
  } | null;
}

export function SecurityEcosystemPanel({ activeWorkspaceId }: { activeWorkspaceId?: string }) {
  const [loading, setLoading] = React.useState(true);
  const [vendors, setVendors] = React.useState<Record<"aikido" | "wiz", VendorIntegrationRow | null>>({
    aikido: null,
    wiz: null,
  });
  const [syncing, setSyncing] = React.useState<string | null>(null);
  const [drafts, setDrafts] = React.useState<Record<"aikido" | "wiz", { clientId: string; clientSecret: string; oauthTokenUrl: string; externalId: string }>>({
    aikido: { clientId: "", clientSecret: "", oauthTokenUrl: "", externalId: "" },
    wiz: { clientId: "", clientSecret: "", oauthTokenUrl: "", externalId: "" },
  });

  const loadVendors = React.useCallback(async () => {
    setLoading(true);
    try {
      const q = activeWorkspaceId ? `?workspaceId=${encodeURIComponent(activeWorkspaceId)}` : "";
      const res = await fetch(`/api/enterprise/security-integrations${q}`, { cache: "no-store" });
      const j = (await res.json().catch(() => null)) as {
        ok?: boolean;
        data?: { integrations: VendorIntegrationRow[] };
      } | null;
      if (res.ok && j?.ok && j.data) {
        const next: Record<"aikido" | "wiz", VendorIntegrationRow | null> = { aikido: null, wiz: null };
        for (const row of j.data.integrations) {
          if (row.vendor === "aikido" || row.vendor === "wiz") {
            next[row.vendor] = row;
          }
        }
        setVendors(next);
      }
    } finally {
      setLoading(false);
    }
  }, [activeWorkspaceId]);

  React.useEffect(() => {
    void loadVendors();
  }, [loadVendors]);

  const handleConnect = async (vendor: "aikido" | "wiz") => {
    const d = drafts[vendor];
    setSyncing(`connect-${vendor}`);
    try {
      const res = await fetch("/api/enterprise/security-integrations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "connect",
          workspaceId: activeWorkspaceId,
          vendor,
          clientId: d.clientId,
          clientSecret: d.clientSecret || undefined,
          oauthTokenUrl: d.oauthTokenUrl || undefined,
          externalTenantOrRepoId: d.externalId || undefined,
        }),
      });
      const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !j?.ok) {
        toast.error(j?.error || `Failed to connect ${vendor}`);
        return;
      }
      toast.success(`${vendor === "wiz" ? "Wiz" : "Aikido AI"} connected.`);
      setDrafts((prev) => ({ ...prev, [vendor]: { ...prev[vendor], clientSecret: "" } }));
      await loadVendors();
    } finally {
      setSyncing(null);
    }
  };

  const handleSync = async (vendor: "aikido" | "wiz") => {
    setSyncing(`sync-${vendor}`);
    try {
      const res = await fetch("/api/enterprise/security-integrations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "sync", workspaceId: activeWorkspaceId, vendor }),
      });
      const j = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        data?: { summary?: { totalFindings?: number; scannedProjects?: number } };
      } | null;
      if (!res.ok || !j?.ok) {
        toast.error(j?.error || `Failed to sync ${vendor}`);
        return;
      }
      toast.success(
        `${vendor === "wiz" ? "Wiz SCA/SAST" : "Aikido Pentest"} complete: ${j.data?.summary?.totalFindings ?? 0} findings across ${j.data?.summary?.scannedProjects ?? 0} projects.`
      );
      await loadVendors();
    } finally {
      setSyncing(null);
    }
  };

  const downloadComplianceJson = (row: VendorIntegrationRow) => {
    const blob = new Blob([JSON.stringify(row.complianceArtifactsJson || {}, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `hyper-${row.vendor}-soc2-iso27001-sarif.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-12 text-xs text-neutral-500">
        <Loader2 className="size-4 animate-spin" /> Loading Security Ecosystem connectors…
      </div>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {(
        [
          {
            id: "aikido" as const,
            title: "Aikido AI (Dynamic Pentest + SOC 2 / ISO 27001)",
            subtitle: "Runs automated dynamic attack checks across workspace projects and compiles live SOC 2 Type II & ISO 27001 evidence bundles.",
          },
          {
            id: "wiz" as const,
            title: "Wiz (SCA / SAST & SARIF 2.1.0)",
            subtitle: "Connects Wiz OAuth client credentials or local SAST/SCA evaluation to detect dependency CVEs and code vulnerabilities.",
          },
        ] as const
      ).map((cfg) => {
        const existing = vendors[cfg.id];
        const draft = drafts[cfg.id];
        return (
          <section key={cfg.id} className="rounded-2xl border border-neutral-200 bg-white p-5 space-y-4 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold flex items-center gap-2">
                  <ShieldCheck className="size-4 text-indigo-600" />
                  {cfg.title}
                </h2>
                <p className="mt-1 text-neutral-500">{cfg.subtitle}</p>
              </div>
              <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-[10px] font-semibold uppercase">
                {existing?.lastSyncStatus || "not connected"}
              </span>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              <input
                type="text"
                value={draft.clientId}
                onChange={(e) => setDrafts((p) => ({ ...p, [cfg.id]: { ...p[cfg.id], clientId: e.target.value } }))}
                placeholder={existing?.clientId || "OAuth Client ID (optional for built-in scan)"}
                className="h-9 rounded-lg border border-neutral-200 px-2.5"
              />
              <PasswordInput
                value={draft.clientSecret}
                onChange={(e) => setDrafts((p) => ({ ...p, [cfg.id]: { ...p[cfg.id], clientSecret: e.target.value } }))}
                placeholder={existing?.hasSecret ? "•••••••• (stored encrypted)" : "OAuth Client Secret / API Token"}
                className="h-9 rounded-lg border-neutral-200 px-2.5 text-xs shadow-none"
              />
              <input
                type="url"
                value={draft.oauthTokenUrl}
                onChange={(e) => setDrafts((p) => ({ ...p, [cfg.id]: { ...p[cfg.id], oauthTokenUrl: e.target.value } }))}
                placeholder={existing?.oauthTokenUrl || (cfg.id === "wiz" ? "https://auth.app.wiz.io/oauth/token" : "https://app.aikido.dev/oauth/token")}
                className="h-9 rounded-lg border border-neutral-200 px-2.5 sm:col-span-2"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={syncing !== null}
                onClick={() => void handleConnect(cfg.id)}
              >
                {syncing === `connect-${cfg.id}` ? "Connecting…" : existing ? "Update Connection" : "Connect Integration"}
              </Button>
              <Button
                type="button"
                disabled={syncing !== null}
                onClick={() => void handleSync(cfg.id)}
                className="gap-1.5"
              >
                <RefreshCw className={`size-3.5 ${syncing === `sync-${cfg.id}` ? "animate-spin" : ""}`} />
                Run Scan &amp; Compile Evidence
              </Button>
              {existing?.complianceArtifactsJson && (
                <Button type="button" variant="outline" onClick={() => downloadComplianceJson(existing)} className="gap-1.5">
                  <Download className="size-3.5" /> SOC 2 / ISO 27001 / SARIF JSON
                </Button>
              )}
            </div>

            {existing?.complianceArtifactsJson?.controls && (
              <div className="space-y-1.5 pt-2 border-t border-neutral-200">
                <p className="font-semibold text-neutral-800">
                  Latest Compliance Evidence ({existing.lastFindingsCount} findings synced)
                </p>
                {existing.complianceArtifactsJson.controls.map((c) => (
                  <div key={c.controlId} className="flex items-start justify-between gap-2 rounded-lg bg-neutral-50 px-2.5 py-1.5">
                    <div>
                      <span className="font-mono font-semibold">{c.controlId}</span> ({c.framework}): {c.title}
                      <p className="text-[11px] text-neutral-500">{c.evidence}</p>
                    </div>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                        c.status === "passing" ? "bg-emerald-500/10 text-emerald-700" : "bg-amber-500/10 text-amber-800"
                      }`}
                    >
                      {c.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
