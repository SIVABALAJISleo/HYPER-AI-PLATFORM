"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Database,
  KeyRound,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { AccountBar } from "@/components/AccountBar";
import { Logo } from "@/components/brand/Logo";
import { ByocKmsPanel, OrgActionCenterPanel, SecurityEcosystemPanel } from "@/components/enterprise/EnterpriseInfraPanels";
import { Button } from "@/components/ui/button";
import { PasswordInput } from "@/components/ui/password-input";

interface InsightProjectRow {
  projectId: string;
  title: string | null;
  visibility: string;
  isPublic: boolean;
  securityReviewPriority: "low" | "standard" | "high" | "critical";
  lastSecurityScore: number | null;
  lastSecurityScanAt: string | null;
}

interface SecurityMemoryRow {
  id: string;
  vcaasProjectId: string | null;
  rule: string;
  filePattern: string;
  status: "accepted-risk" | "remediated" | "policy-note";
  note: string;
  createdAt: string;
}

interface SecuritySweepRow {
  id: string;
  vcaasProjectId: string;
  scanType: string;
  status: string;
  score: number;
  criticalCount: number;
  warningCount: number;
  piiCount: number;
  creditsCharged: number;
  summary: string | null;
  createdAt: string;
}

interface WorkspaceSecurityInfo {
  id: string;
  name: string;
  plan: string;
  role: string;
  securityScanSchedule: "manual" | "weekly" | "monthly";
  lastSecuritySweepAt: string | null;
  internalPublishOnly: boolean;
}

interface ScimGroupMappingRow {
  id: string;
  externalGroupId: string;
  displayName: string;
  mappedRole: "admin" | "editor" | "viewer";
  memberCount: number;
}

interface SsoSettings {
  workspaceId: string;
  workspaceName: string;
  role: string;
  ssoEnabled: boolean;
  ssoProtocol: "saml" | "oidc";
  ssoDomain: string;
  ssoEntityId: string;
  ssoSsoUrl: string;
  hasCertificate: boolean;
  oidcClientId: string;
  hasOidcSecret: boolean;
  oidcIssuerUrl: string;
  oidcAuthUrl: string;
  oidcTokenUrl: string;
  oidcUserInfoUrl: string;
  oidcScopes: string;
  scimEnabled: boolean;
  hasScimToken: boolean;
  internalPublishOnly: boolean;
  securityScanSchedule: "manual" | "weekly" | "monthly";
  scimGroupMappings?: ScimGroupMappingRow[];
}

type SecurityTabId = "insights" | "org" | "byoc" | "integrations" | "identity";

export function SecurityInsightsConsole() {
  const [tab, setTab] = React.useState<SecurityTabId>(() => {
    if (typeof window === "undefined") return "insights";
    const p = new URLSearchParams(window.location.search).get("tab");
    return p === "org" || p === "byoc" || p === "integrations" || p === "identity" ? p : "insights";
  });
  const [loading, setLoading] = React.useState(true);
  const [workspace, setWorkspace] = React.useState<WorkspaceSecurityInfo | null>(null);
  const [projects, setProjects] = React.useState<InsightProjectRow[]>([]);
  const [memories, setMemories] = React.useState<SecurityMemoryRow[]>([]);
  const [sweeps, setSweeps] = React.useState<SecuritySweepRow[]>([]);
  const [sso, setSso] = React.useState<SsoSettings | null>(null);

  const [sweeping, setSweeping] = React.useState(false);
  const [pentestingId, setPentestingId] = React.useState<string | null>(null);
  const [newRule, setNewRule] = React.useState("missing-secret");
  const [newPattern, setNewPattern] = React.useState("*");
  const [newStatus, setNewStatus] = React.useState<"accepted-risk" | "remediated" | "policy-note">("accepted-risk");
  const [newNote, setNewNote] = React.useState("");

  const [savingSso, setSavingSso] = React.useState(false);
  const [revealedScimToken, setRevealedScimToken] = React.useState<string | null>(null);
  const [certDraft, setCertDraft] = React.useState("");
  const [oidcSecretDraft, setOidcSecretDraft] = React.useState("");
  const [newScimGroup, setNewScimGroup] = React.useState("");
  const [newScimRole, setNewScimRole] = React.useState<"admin" | "editor" | "viewer">("admin");

  const loadAll = React.useCallback(async () => {
    setLoading(true);
    try {
      const [insRes, ssoRes] = await Promise.all([
        fetch("/api/enterprise/security-insights", { cache: "no-store" }),
        fetch("/api/enterprise/sso", { cache: "no-store" }),
      ]);
      const insJson = (await insRes.json().catch(() => null)) as {
        ok?: boolean;
        data?: {
          workspace: WorkspaceSecurityInfo | null;
          projects: InsightProjectRow[];
          memories: SecurityMemoryRow[];
          sweeps: SecuritySweepRow[];
        };
      } | null;
      if (insRes.ok && insJson?.ok && insJson.data) {
        setWorkspace(insJson.data.workspace);
        setProjects(insJson.data.projects);
        setMemories(insJson.data.memories);
        setSweeps(insJson.data.sweeps);
      }

      const ssoJson = (await ssoRes.json().catch(() => null)) as {
        ok?: boolean;
        data?: SsoSettings;
      } | null;
      if (ssoRes.ok && ssoJson?.ok && ssoJson.data) {
        setSso(ssoJson.data);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleScheduleChange = async (schedule: "manual" | "weekly" | "monthly") => {
    if (!workspace) return;
    const res = await fetch("/api/enterprise/security-insights", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "updatePolicy",
        workspaceId: workspace.id,
        securityScanSchedule: schedule,
      }),
    });
    if (res.ok) {
      toast.success(`Deep scan schedule set to ${schedule}`);
      setWorkspace((prev) => (prev ? { ...prev, securityScanSchedule: schedule } : prev));
    } else {
      toast.error("Only workspace admins can change the schedule.");
    }
  };

  const handleRunSweep = async (includePii: boolean) => {
    if (!workspace || sweeping) return;
    setSweeping(true);
    try {
      const res = await fetch("/api/enterprise/security-insights", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "runSweep", workspaceId: workspace.id, includePii }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        data?: { scannedProjects: number };
        error?: string;
      } | null;
      if (!res.ok || !json?.ok) {
        toast.error(json?.error || "Org security sweep failed.");
        return;
      }
      toast.success(`Audited ${json.data?.scannedProjects ?? 0} workspace projects.`);
      await loadAll();
    } finally {
      setSweeping(false);
    }
  };

  const handleRunPentest = async (projectId: string) => {
    if (!workspace || pentestingId) return;
    setPentestingId(projectId);
    try {
      const res = await fetch("/api/enterprise/security-insights", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "runPentest", workspaceId: workspace.id, projectId }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        data?: { report?: { score: number; criticalCount: number; piiCount: number } };
      } | null;
      if (!res.ok || !json?.ok) {
        toast.error(json?.error || "AI penetration test failed.");
        return;
      }
      toast.success(
        `AI Pentest complete (${projectId}): Score ${json.data?.report?.score ?? 0}/100`
      );
      window.dispatchEvent(new Event("creable:refresh-account"));
      await loadAll();
    } finally {
      setPentestingId(null);
    }
  };

  const handlePriorityChange = async (
    projectId: string,
    priority: "low" | "standard" | "high" | "critical"
  ) => {
    if (!workspace) return;
    const res = await fetch("/api/enterprise/security-insights", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "updatePriority",
        workspaceId: workspace.id,
        projectId,
        priority,
      }),
    });
    if (res.ok) {
      toast.success(`Updated priority for ${projectId}`);
      await loadAll();
    }
  };

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspace || !newNote.trim()) return;
    const res = await fetch("/api/enterprise/security-insights", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "addMemory",
        workspaceId: workspace.id,
        rule: newRule,
        filePattern: newPattern.trim() || "*",
        status: newStatus,
        note: newNote.trim(),
      }),
    });
    if (res.ok) {
      setNewNote("");
      toast.success("Saved to org Security Memory");
      await loadAll();
    }
  };

  const handleDeleteMemory = async (memoryId: string) => {
    if (!workspace) return;
    const res = await fetch("/api/enterprise/security-insights", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "deleteMemory", workspaceId: workspace.id, memoryId }),
    });
    if (res.ok) {
      await loadAll();
    }
  };

  const handleSaveSso = async (rotateScimToken = false) => {
    if (!sso || savingSso) return;
    setSavingSso(true);
    try {
      const res = await fetch("/api/enterprise/sso", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workspaceId: sso.workspaceId,
          ssoEnabled: sso.ssoEnabled,
          ssoProtocol: sso.ssoProtocol,
          ssoDomain: sso.ssoDomain,
          ssoEntityId: sso.ssoEntityId,
          ssoSsoUrl: sso.ssoSsoUrl,
          ssoCertificatePem: certDraft.trim() || undefined,
          oidcClientId: sso.oidcClientId,
          oidcClientSecret: oidcSecretDraft.trim() || undefined,
          oidcIssuerUrl: sso.oidcIssuerUrl,
          oidcAuthUrl: sso.oidcAuthUrl,
          oidcTokenUrl: sso.oidcTokenUrl,
          oidcUserInfoUrl: sso.oidcUserInfoUrl,
          oidcScopes: sso.oidcScopes,
          scimEnabled: sso.scimEnabled,
          rotateScimToken,
          internalPublishOnly: sso.internalPublishOnly,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        data?: SsoSettings & { generatedScimToken?: string | null };
      } | null;
      if (!res.ok || !json?.ok) {
        toast.error(json?.error || "Could not update enterprise configuration.");
        return;
      }
      if (json.data?.generatedScimToken) {
        setRevealedScimToken(json.data.generatedScimToken);
      }
      setCertDraft("");
      setOidcSecretDraft("");
      toast.success("Enterprise identity & publishing policies saved");
      await loadAll();
    } finally {
      setSavingSso(false);
    }
  };

  const handleAddScimGroup = async () => {
    if (!sso || !newScimGroup.trim()) return;
    const res = await fetch("/api/enterprise/sso", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "upsertGroupMapping",
        workspaceId: sso.workspaceId,
        displayName: newScimGroup.trim(),
        mappedRole: newScimRole,
      }),
    });
    if (res.ok) {
      setNewScimGroup("");
      toast.success("SCIM group role mapping saved");
      await loadAll();
    }
  };

  const handleDeleteScimGroup = async (mappingId: string) => {
    if (!sso) return;
    await fetch("/api/enterprise/sso", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "deleteGroupMapping",
        workspaceId: sso.workspaceId,
        mappingId,
      }),
    });
    await loadAll();
  };

  return (
    <div className="min-h-screen bg-[#fafafa] text-neutral-900">
      <header className="sticky top-0 z-20 border-b border-neutral-200 bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-5 sm:px-8">
          <div className="flex items-center gap-4">
            <Logo />
            <span className="hidden rounded-full border border-neutral-200 bg-neutral-100 px-2.5 py-0.5 text-[11px] font-medium text-neutral-700 sm:inline-flex">
              Enterprise Security &amp; Governance
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-neutral-200 bg-white px-3 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
            >
              <ArrowLeft className="size-3.5" /> Workspace
            </Link>
            <AccountBar />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-8 sm:px-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              {workspace ? `${workspace.name} — Security Insights` : "Enterprise Security Insights"}
            </h1>
            <p className="mt-1 text-sm text-neutral-600">
              Cross-project review priority, scheduled deep &amp; PII scans, org security memory, paid AI penetration testing, SAML SSO, SCIM provisioning, and internal publish gates.
            </p>
          </div>
          <div className="flex flex-wrap gap-1 rounded-xl border border-neutral-200 bg-white p-1">
            {(
              [
                ["insights", "Security Insights"],
                ["org", "Org & Action Center"],
                ["byoc", "Cloud (BYOC) & KMS"],
                ["integrations", "Aikido & Wiz"],
                ["identity", "SSO & SCIM"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  tab === id ? "bg-neutral-900 text-white" : "text-neutral-600 hover:text-neutral-900"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-20 text-sm text-neutral-500">
            <Loader2 className="mr-2 size-4 animate-spin" /> Loading workspace governance console...
          </div>
        ) : tab === "org" ? (
          <OrgActionCenterPanel activeWorkspaceId={workspace?.id} />
        ) : tab === "byoc" ? (
          <ByocKmsPanel activeWorkspaceId={workspace?.id} />
        ) : tab === "integrations" ? (
          <SecurityEcosystemPanel activeWorkspaceId={workspace?.id} />
        ) : tab === "insights" ? (
          <div className="space-y-6">
            {/* Scheduled Deep Scans + PII Sweep Toolbar */}
            <section className="rounded-2xl border border-neutral-200 bg-white p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <CalendarClock className="mt-0.5 size-5 text-violet-600 shrink-0" />
                <div>
                  <h2 className="text-sm font-semibold">Scheduled Deep Scans &amp; Enterprise PII Audit</h2>
                  <p className="text-xs text-neutral-600">
                    {workspace?.lastSecuritySweepAt
                      ? `Last org-wide sweep: ${new Date(workspace.lastSecuritySweepAt).toLocaleString()}`
                      : "Run weekly or monthly org-wide static + PII audits across all workspace projects."}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={workspace?.securityScanSchedule || "manual"}
                  onChange={(e) =>
                    void handleScheduleChange(e.target.value as "manual" | "weekly" | "monthly")
                  }
                  className="h-8 rounded-lg border border-neutral-200 bg-white px-2.5 text-xs font-medium"
                >
                  <option value="manual">Schedule: Manual only</option>
                  <option value="weekly">Schedule: Weekly automated</option>
                  <option value="monthly">Schedule: Monthly automated</option>
                </select>
                <Button
                  type="button"
                  size="sm"
                  disabled={sweeping}
                  onClick={() => void handleRunSweep(true)}
                  className="h-8 gap-1.5 text-xs"
                >
                  {sweeping ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
                  Run Org Deep + PII Sweep
                </Button>
              </div>
            </section>

            {/* Cross-Project Review Priority Queue */}
            <section className="rounded-2xl border border-neutral-200 bg-white overflow-hidden">
              <div className="border-b border-neutral-200 px-5 py-3.5 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="size-4 text-rose-600" />
                  <h2 className="text-sm font-semibold">Cross-Project Review Priority</h2>
                </div>
                <span className="text-xs text-neutral-500">{projects.length} projects</span>
              </div>

              {projects.length === 0 ? (
                <div className="p-8 text-center text-sm text-neutral-500">
                  No projects in this workspace yet.
                </div>
              ) : (
                <div className="divide-y divide-neutral-200">
                  {projects.map((p) => (
                    <div key={p.projectId} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <Link
                            href={`/project/${encodeURIComponent(p.projectId)}`}
                            className="font-mono text-sm font-medium text-neutral-900 hover:underline"
                          >
                            {p.title || p.projectId}
                          </Link>
                          <span className="rounded-full border border-neutral-200 px-2 py-0.5 text-[10px] font-medium uppercase text-neutral-600">
                            {p.visibility === "workspace" ? "Internal Only" : p.isPublic ? "Public Showcase" : "Standard"}
                          </span>
                        </div>
                        <p className="text-xs text-neutral-500 mt-0.5">
                          Score: {p.lastSecurityScore !== null ? `${p.lastSecurityScore}/100` : "Not scanned yet"}
                          {p.lastSecurityScanAt
                            ? ` · Last audited ${new Date(p.lastSecurityScanAt).toLocaleDateString()}`
                            : ""}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={p.securityReviewPriority}
                          onChange={(e) =>
                            void handlePriorityChange(
                              p.projectId,
                              e.target.value as "low" | "standard" | "high" | "critical"
                            )
                          }
                          className="h-8 rounded-lg border border-neutral-200 bg-white px-2 text-xs font-medium"
                        >
                          <option value="critical">Priority: Critical</option>
                          <option value="high">Priority: High</option>
                          <option value="standard">Priority: Standard</option>
                          <option value="low">Priority: Low</option>
                        </select>

                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={pentestingId === p.projectId}
                          onClick={() => void handleRunPentest(p.projectId)}
                          className="h-8 gap-1.5 text-xs"
                        >
                          {pentestingId === p.projectId ? (
                            <Loader2 className="size-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="size-3.5 text-violet-600" />
                          )}
                          AI Pentest (5 credits)
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Security Memory & Recent Sweeps Grid */}
            <div className="grid gap-6 lg:grid-cols-2">
              {/* Security Memory */}
              <section className="rounded-2xl border border-neutral-200 bg-white p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <Database className="size-4 text-blue-600" />
                  <h2 className="text-sm font-semibold">Security Memory (Exceptions &amp; Remediation Policy)</h2>
                </div>

                <form onSubmit={(e) => void handleAddMemory(e)} className="grid gap-2 sm:grid-cols-2">
                  <select
                    value={newRule}
                    onChange={(e) => setNewRule(e.target.value)}
                    className="h-8 rounded-lg border border-neutral-200 px-2 text-xs"
                  >
                    <option value="missing-secret">Rule: missing-secret</option>
                    <option value="enterprise-pii-exposure">Rule: enterprise-pii-exposure</option>
                    <option value="unauthenticated-api-mutation">Rule: unauthenticated-api-mutation</option>
                    <option value="ai-pentest-vector">Rule: ai-pentest-vector</option>
                    <option value="*">Rule: * (all rules)</option>
                  </select>
                  <select
                    value={newStatus}
                    onChange={(e) =>
                      setNewStatus(e.target.value as "accepted-risk" | "remediated" | "policy-note")
                    }
                    className="h-8 rounded-lg border border-neutral-200 px-2 text-xs"
                  >
                    <option value="accepted-risk">Status: Accepted Risk</option>
                    <option value="remediated">Status: Remediated</option>
                    <option value="policy-note">Status: Policy Note</option>
                  </select>
                  <input
                    type="text"
                    value={newPattern}
                    onChange={(e) => setNewPattern(e.target.value)}
                    placeholder="File pattern (e.g. src/app/api/public/* or *)"
                    className="h-8 rounded-lg border border-neutral-200 px-2.5 text-xs sm:col-span-2"
                  />
                  <div className="flex gap-2 sm:col-span-2">
                    <input
                      type="text"
                      value={newNote}
                      onChange={(e) => setNewNote(e.target.value)}
                      placeholder="Justification or compliance context..."
                      className="h-8 flex-1 rounded-lg border border-neutral-200 px-2.5 text-xs"
                    />
                    <Button type="submit" size="sm" className="h-8 gap-1 text-xs">
                      <Plus className="size-3.5" /> Add
                    </Button>
                  </div>
                </form>

                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {memories.length === 0 ? (
                    <p className="text-xs text-neutral-500">No security memory rules recorded yet.</p>
                  ) : (
                    memories.map((m) => (
                      <div
                        key={m.id}
                        className="flex items-start justify-between gap-2 rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2 text-xs"
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                            <span className="font-semibold text-neutral-900">{m.rule}</span>
                            <span className="text-neutral-400">on</span>
                            <span>{m.filePattern}</span>
                            <span className="rounded bg-blue-500/10 px-1.5 py-0.5 text-[10px] text-blue-700">
                              {m.status}
                            </span>
                          </div>
                          <p className="mt-1 text-neutral-600">{m.note}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDeleteMemory(m.id)}
                          className="text-neutral-400 hover:text-rose-600"
                          title="Delete memory rule"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </section>

              {/* Recent Audit Sweeps & AI Pentests */}
              <section className="rounded-2xl border border-neutral-200 bg-white p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="size-4 text-emerald-600" />
                  <h2 className="text-sm font-semibold">Recent Deep Scans &amp; AI Pentest Runs</h2>
                </div>
                <div className="space-y-2 max-h-80 overflow-y-auto">
                  {sweeps.length === 0 ? (
                    <p className="text-xs text-neutral-500">No org sweeps or pentests executed yet.</p>
                  ) : (
                    sweeps.map((s) => (
                      <div key={s.id} className="rounded-xl border border-neutral-200 px-3 py-2.5 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-semibold text-neutral-900">
                            {s.vcaasProjectId} · {s.scanType}
                          </span>
                          <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-[11px] font-medium">
                            Score {s.score}/100
                          </span>
                        </div>
                        <p className="text-neutral-600">{s.summary}</p>
                        <p className="text-[11px] text-neutral-400">
                          {new Date(s.createdAt).toLocaleString()}
                          {s.creditsCharged > 0 ? ` · ${s.creditsCharged} credits charged` : ""}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </section>
            </div>
          </div>
        ) : (
          /* SAML 2.0 / OIDC SSO, SCIM Groups & Internal Workspace Publishing Gate */
          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-2xl border border-neutral-200 bg-white p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Lock className="size-4 text-violet-600" />
                  <h2 className="text-sm font-semibold">Enterprise Single Sign-On (SAML 2.0 / OIDC)</h2>
                </div>
                {sso && (
                  <select
                    value={sso.ssoProtocol || "saml"}
                    onChange={(e) => setSso({ ...sso, ssoProtocol: e.target.value as "saml" | "oidc" })}
                    className="h-8 rounded-lg border border-neutral-200 bg-white px-2 text-xs font-medium"
                  >
                    <option value="saml">Protocol: SAML 2.0</option>
                    <option value="oidc">Protocol: OpenID Connect (OIDC PKCE)</option>
                  </select>
                )}
              </div>
              {sso ? (
                <div className="space-y-3 text-xs">
                  <label className="flex items-center justify-between rounded-xl border border-neutral-200 p-3">
                    <span className="font-medium">Require Enterprise SSO for corporate domain</span>
                    <input
                      type="checkbox"
                      checked={sso.ssoEnabled}
                      onChange={(e) => setSso({ ...sso, ssoEnabled: e.target.checked })}
                      className="size-4 accent-violet-600"
                    />
                  </label>
                  <div>
                    <label className="block font-medium text-neutral-700 mb-1">Verified Corporate Email Domain</label>
                    <input
                      type="text"
                      value={sso.ssoDomain}
                      onChange={(e) => setSso({ ...sso, ssoDomain: e.target.value })}
                      placeholder="acme.com"
                      className="h-9 w-full rounded-lg border border-neutral-200 px-3"
                    />
                  </div>
                  {sso.ssoProtocol === "oidc" ? (
                    <>
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        <div>
                          <label className="block font-medium text-neutral-700 mb-1">OIDC Client ID</label>
                          <input
                            type="text"
                            value={sso.oidcClientId}
                            onChange={(e) => setSso({ ...sso, oidcClientId: e.target.value })}
                            placeholder="0oa..."
                            className="h-9 w-full rounded-lg border border-neutral-200 px-3"
                          />
                        </div>
                        <div>
                          <label className="block font-medium text-neutral-700 mb-1">
                            OIDC Client Secret ({sso.hasOidcSecret ? "Encrypted" : "Optional PKCE"})
                          </label>
                          <PasswordInput
                            value={oidcSecretDraft}
                            onChange={(e) => setOidcSecretDraft(e.target.value)}
                            placeholder="••••••••"
                            className="h-9 w-full rounded-lg border-neutral-200 px-3 text-xs shadow-none"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block font-medium text-neutral-700 mb-1">OIDC Issuer URL (auto-discovers endpoints)</label>
                        <input
                          type="url"
                          value={sso.oidcIssuerUrl}
                          onChange={(e) => setSso({ ...sso, oidcIssuerUrl: e.target.value })}
                          placeholder="https://login.microsoftonline.com/<tenant>/v2.0"
                          className="h-9 w-full rounded-lg border border-neutral-200 px-3"
                        />
                      </div>
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        <input
                          type="url"
                          value={sso.oidcAuthUrl}
                          onChange={(e) => setSso({ ...sso, oidcAuthUrl: e.target.value })}
                          placeholder="Authorization URL override (optional)"
                          className="h-9 w-full rounded-lg border border-neutral-200 px-3"
                        />
                        <input
                          type="url"
                          value={sso.oidcTokenUrl}
                          onChange={(e) => setSso({ ...sso, oidcTokenUrl: e.target.value })}
                          placeholder="Token URL override (optional)"
                          className="h-9 w-full rounded-lg border border-neutral-200 px-3"
                        />
                      </div>
                    </>
                  ) : (
                    <>
                      <div>
                        <label className="block font-medium text-neutral-700 mb-1">IdP Entity ID / Issuer URI</label>
                        <input
                          type="text"
                          value={sso.ssoEntityId}
                          onChange={(e) => setSso({ ...sso, ssoEntityId: e.target.value })}
                          placeholder="https://idp.okta.com/exk..."
                          className="h-9 w-full rounded-lg border border-neutral-200 px-3"
                        />
                      </div>
                      <div>
                        <label className="block font-medium text-neutral-700 mb-1">SAML 2.0 SSO Endpoint URL</label>
                        <input
                          type="url"
                          value={sso.ssoSsoUrl}
                          onChange={(e) => setSso({ ...sso, ssoSsoUrl: e.target.value })}
                          placeholder="https://idp.okta.com/app/.../sso/saml"
                          className="h-9 w-full rounded-lg border border-neutral-200 px-3"
                        />
                      </div>
                      <div>
                        <label className="block font-medium text-neutral-700 mb-1">
                          X.509 IdP Certificate ({sso.hasCertificate ? "Configured — paste to replace" : "Recommended PEM for RSA XMLDSig verification"})
                        </label>
                        <textarea
                          rows={3}
                          value={certDraft}
                          onChange={(e) => setCertDraft(e.target.value)}
                          placeholder="-----BEGIN CERTIFICATE-----"
                          className="w-full rounded-lg border border-neutral-200 p-2 font-mono text-[11px]"
                        />
                      </div>
                    </>
                  )}
                  <Button type="button" disabled={savingSso} onClick={() => void handleSaveSso(false)}>
                    {savingSso ? "Saving..." : "Save Enterprise SSO Settings"}
                  </Button>
                </div>
              ) : null}
            </section>

            <div className="space-y-6">
              {/* SCIM 2.0 Users & Group-to-Role Provisioning */}
              <section className="rounded-2xl border border-neutral-200 bg-white p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <KeyRound className="size-4 text-blue-600" />
                  <h2 className="text-sm font-semibold">SCIM 2.0 Directory &amp; Group-to-Role Sync</h2>
                </div>
                {sso ? (
                  <div className="space-y-3 text-xs">
                    <label className="flex items-center justify-between rounded-xl border border-neutral-200 p-3">
                      <span className="font-medium">Enable SCIM 2.0 (`/api/scim/v2/Users` &amp; `/api/scim/v2/Groups`)</span>
                      <input
                        type="checkbox"
                        checked={sso.scimEnabled}
                        onChange={(e) => setSso({ ...sso, scimEnabled: e.target.checked })}
                        className="size-4 accent-blue-600"
                      />
                    </label>
                    <p className="text-neutral-600">
                      Status: {sso.hasScimToken ? "SCIM bearer token active (stored hashed)." : "No SCIM token issued yet."}
                    </p>
                    {revealedScimToken && (
                      <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 font-mono text-[11px] break-all text-emerald-900">
                        <p className="font-sans font-semibold mb-1">Copy SCIM Token now (shown once):</p>
                        {revealedScimToken}
                      </div>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <Button type="button" variant="outline" disabled={savingSso} onClick={() => void handleSaveSso(true)}>
                        {sso.hasScimToken ? "Rotate SCIM Bearer Token" : "Generate SCIM Bearer Token"}
                      </Button>
                    </div>

                    <div className="border-t border-neutral-200 pt-3 space-y-2">
                      <p className="font-semibold text-neutral-800">SCIM Group → Workspace Role Mappings</p>
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={newScimGroup}
                          onChange={(e) => setNewScimGroup(e.target.value)}
                          placeholder="IdP group name (e.g. Hyper-Admins)"
                          className="h-8 flex-1 rounded-lg border border-neutral-200 px-2.5"
                        />
                        <select
                          value={newScimRole}
                          onChange={(e) => setNewScimRole(e.target.value as "admin" | "editor" | "viewer")}
                          className="h-8 rounded-lg border border-neutral-200 px-2"
                        >
                          <option value="admin">admin</option>
                          <option value="editor">editor</option>
                          <option value="viewer">viewer</option>
                        </select>
                        <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => void handleAddScimGroup()}>
                          Add
                        </Button>
                      </div>
                      {(sso.scimGroupMappings || []).map((g) => (
                        <div key={g.id} className="flex items-center justify-between rounded-lg bg-neutral-50 border border-neutral-200 px-2.5 py-1.5">
                          <span>
                            <span className="font-mono font-semibold">{g.displayName}</span> →{" "}
                            <span className="rounded bg-blue-500/10 px-1.5 py-0.5 text-[10px] font-medium text-blue-700">
                              {g.mappedRole}
                            </span>{" "}
                            <span className="text-neutral-400">({g.memberCount} synced)</span>
                          </span>
                          <button type="button" onClick={() => void handleDeleteScimGroup(g.id)} className="text-neutral-400 hover:text-rose-600">
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </section>

              {/* Workspace-Only Internal Publishing Gate */}
              <section className="rounded-2xl border border-neutral-200 bg-white p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="size-4 text-emerald-600" />
                  <h2 className="text-sm font-semibold">Workspace-Only Internal Publishing Gate</h2>
                </div>
                {sso ? (
                  <div className="space-y-3 text-xs">
                    <label className="flex items-center justify-between rounded-xl border border-neutral-200 p-3">
                      <div>
                        <p className="font-medium">Enforce Workspace-Only Internal Publishing</p>
                        <p className="text-neutral-500 mt-0.5">
                          Blocks public Showcase listings across this workspace and restricts published previews to signed-in workspace members.
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={sso.internalPublishOnly}
                        onChange={(e) => setSso({ ...sso, internalPublishOnly: e.target.checked })}
                        className="size-4 accent-emerald-600"
                      />
                    </label>
                    <Button type="button" disabled={savingSso} onClick={() => void handleSaveSso(false)}>
                      Save Publishing Gate Policy
                    </Button>
                  </div>
                ) : null}
              </section>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
