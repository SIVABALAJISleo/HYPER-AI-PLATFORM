"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2, RefreshCw, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Logo } from "@/components/brand/Logo";
import { AccountBar } from "@/components/AccountBar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface AdminUserRow {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  role: string;
  banned: boolean;
  createdAt: string;
  creditsBalance: number;
  freeCreditsGranted: boolean;
  projectsCount: number;
}

interface AdminAuditRow {
  id: string;
  actorUserId: string | null;
  actorEmail: string | null;
  targetUserId: string | null;
  targetEmail: string | null;
  action: string;
  resourceType: string | null;
  resourceId: string | null;
  ipAddress: string | null;
  details: Record<string, unknown> | null;
  createdAt: string;
}

export function AdminDashboard() {
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [logs, setLogs] = useState<AdminAuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [selectedUserId, setSelectedUserId] = useState("");
  const [deltaInput, setDeltaInput] = useState("10");
  const [reasonInput, setReasonInput] = useState("Manual credit grant");
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [usersRes, logsRes] = await Promise.all([
        fetch("/api/admin/users", { cache: "no-store" }),
        fetch("/api/admin/audit-logs?limit=100", { cache: "no-store" }),
      ]);

      const usersJson = (await usersRes.json()) as {
        ok?: boolean;
        error?: string;
        data?: { users?: AdminUserRow[] };
      };
      const logsJson = (await logsRes.json()) as {
        ok?: boolean;
        error?: string;
        data?: { logs?: AdminAuditRow[] };
      };

      if (!usersRes.ok || !usersJson.ok) {
        throw new Error(usersJson.error || `Failed to load users (HTTP ${usersRes.status})`);
      }
      if (!logsRes.ok || !logsJson.ok) {
        throw new Error(logsJson.error || `Failed to load audit logs (HTTP ${logsRes.status})`);
      }

      const loadedUsers = usersJson.data?.users ?? [];
      setUsers(loadedUsers);
      setLogs(logsJson.data?.logs ?? []);
      setSelectedUserId((prev) =>
        prev && loadedUsers.some((u) => u.id === prev) ? prev : loadedUsers[0]?.id ?? ""
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load admin data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleAdjustCredits = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUserId || saving) return;

    const delta = Number(deltaInput);
    if (!Number.isFinite(delta) || delta === 0) {
      toast.error("Enter a valid non-zero credit delta.");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/admin/credits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: selectedUserId,
          delta,
          reason: reasonInput.trim() || "Admin credit adjustment",
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        data?: { balanceAfter?: number };
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `Adjustment failed (HTTP ${res.status})`);
      }

      toast.success(`Updated balance to ${Number(json.data?.balanceAfter ?? 0).toFixed(2)} credits.`);
      window.dispatchEvent(new Event("creable:refresh-account"));
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to adjust credits.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface-base text-ink">
      <header className="border-b border-hairline bg-surface-1">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5 sm:px-8">
          <div className="flex items-center gap-3">
            <Logo />
            <span className="inline-flex items-center gap-1 rounded-md border border-hairline bg-surface-2 px-2 py-0.5 text-xs font-medium text-ink-2">
              <ShieldCheck className="size-3.5 text-brand" />
              Admin
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-sm text-ink-2 transition-colors hover:bg-black/5"
            >
              <ArrowLeft className="size-3.5" />
              Workspace
            </Link>
            <AccountBar />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-5 py-8 sm:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-ink">
              Tenant Administration
            </h1>
            <p className="mt-1 text-sm text-ink-3">
              Inspect verified accounts, adjust user credit balances, and review the audit ledger.
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => void loadData()} disabled={loading}>
            <RefreshCw className={`mr-1.5 size-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>

        {errorMsg ? (
          <div className="rounded-xl border border-destructive/25 bg-destructive/5 px-4 py-3 text-sm text-destructive">
            {errorMsg}
          </div>
        ) : null}

        <div className="grid gap-6 lg:grid-cols-3">
          <section className="rounded-2xl border border-hairline bg-surface-2 p-5 shadow-card lg:col-span-2">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold text-ink">Users ({users.length})</h2>
            </div>

            {loading && users.length === 0 ? (
              <div className="flex items-center gap-2 py-8 text-sm text-ink-3">
                <Loader2 className="size-4 animate-spin" /> Loading users...
              </div>
            ) : users.length === 0 ? (
              <p className="py-6 text-sm text-ink-3">No users found.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-hairline text-ink-3">
                    <tr>
                      <th className="py-2 pr-3 font-medium">User</th>
                      <th className="py-2 pr-3 font-medium">Role</th>
                      <th className="py-2 pr-3 font-medium">Verified</th>
                      <th className="py-2 pr-3 font-medium">Projects</th>
                      <th className="py-2 pr-3 font-medium text-right">Credits</th>
                      <th className="py-2 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {users.map((u) => (
                      <tr key={u.id} className="hover:bg-surface-1/60">
                        <td className="py-2.5 pr-3">
                          <div className="font-medium text-ink">{u.name}</div>
                          <div className="text-[11px] text-ink-3">{u.email}</div>
                        </td>
                        <td className="py-2.5 pr-3">
                          <span
                            className={`inline-flex rounded-md px-1.5 py-0.5 text-[11px] font-medium ${
                              u.role === "admin"
                                ? "bg-brand-soft text-brand"
                                : "bg-surface-1 text-ink-2"
                            }`}
                          >
                            {u.role}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3">
                          <span className={u.emailVerified ? "text-emerald-700" : "text-amber-700"}>
                            {u.emailVerified ? "Yes" : "Pending"}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 tabular-nums text-ink-2">{u.projectsCount}</td>
                        <td className="py-2.5 pr-3 text-right font-medium tabular-nums text-ink">
                          {u.creditsBalance.toFixed(2)}
                        </td>
                        <td className="py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedUserId(u.id)}
                            className="rounded-md border border-hairline px-2 py-1 text-[11px] font-medium text-ink-2 transition-colors hover:bg-black/5"
                          >
                            Select
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-hairline bg-surface-2 p-5 shadow-card">
            <h2 className="text-base font-semibold text-ink">Adjust Credits</h2>
            <p className="mt-1 text-xs text-ink-3">
              Adds or deducts credits atomically and writes an entry to the credit ledger and audit log.
            </p>

            <form onSubmit={handleAdjustCredits} className="mt-4 space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="admin-user-select">Target user</Label>
                <select
                  id="admin-user-select"
                  value={selectedUserId}
                  onChange={(e) => setSelectedUserId(e.target.value)}
                  className="h-9 w-full rounded-lg border border-input bg-surface-2 px-3 text-sm text-ink outline-none focus:ring-2 focus:ring-ring"
                  disabled={saving || users.length === 0}
                >
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.email} ({u.creditsBalance.toFixed(2)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="credit-delta">Credit delta (+ or -)</Label>
                <Input
                  id="credit-delta"
                  type="number"
                  step="0.5"
                  required
                  value={deltaInput}
                  onChange={(e) => setDeltaInput(e.target.value)}
                  disabled={saving}
                />
                <div className="flex gap-1.5 pt-1">
                  {["5", "25", "100", "-5"].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setDeltaInput(preset)}
                      className="rounded-md border border-hairline bg-surface-1 px-2 py-0.5 text-[11px] font-medium text-ink-2 hover:bg-black/5"
                    >
                      {Number(preset) > 0 ? `+${preset}` : preset}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="credit-reason">Reason</Label>
                <Input
                  id="credit-reason"
                  type="text"
                  maxLength={300}
                  value={reasonInput}
                  onChange={(e) => setReasonInput(e.target.value)}
                  disabled={saving}
                />
              </div>

              <Button type="submit" className="w-full" disabled={saving || !selectedUserId}>
                {saving ? (
                  <>
                    <Loader2 className="mr-2 size-4 animate-spin" />
                    Applying...
                  </>
                ) : (
                  "Apply Credit Adjustment"
                )}
              </Button>
            </form>
          </section>
        </div>

        <section className="rounded-2xl border border-hairline bg-surface-2 p-5 shadow-card">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-semibold text-ink">Recent Audit Logs ({logs.length})</h2>
          </div>

          {logs.length === 0 ? (
            <p className="py-6 text-sm text-ink-3">No audit events recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-hairline text-ink-3">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Timestamp</th>
                    <th className="py-2 pr-3 font-medium">Action</th>
                    <th className="py-2 pr-3 font-medium">Actor</th>
                    <th className="py-2 pr-3 font-medium">Resource</th>
                    <th className="py-2 pr-3 font-medium">IP</th>
                    <th className="py-2 font-medium">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {logs.map((log) => (
                    <tr key={log.id} className="hover:bg-surface-1/60">
                      <td className="whitespace-nowrap py-2 pr-3 tabular-nums text-ink-3">
                        {new Date(log.createdAt).toLocaleString()}
                      </td>
                      <td className="whitespace-nowrap py-2 pr-3">
                        <span className="rounded-md bg-surface-1 px-1.5 py-0.5 font-mono text-[11px] text-ink">
                          {log.action}
                        </span>
                      </td>
                      <td className="py-2 pr-3 text-ink-2">
                        {log.actorEmail || log.actorUserId || "system"}
                      </td>
                      <td className="py-2 pr-3 font-mono text-[11px] text-ink-2">
                        {[log.resourceType, log.resourceId].filter(Boolean).join(":") || "-"}
                      </td>
                      <td className="whitespace-nowrap py-2 pr-3 font-mono text-[11px] text-ink-3">
                        {log.ipAddress || "-"}
                      </td>
                      <td className="max-w-[320px] truncate py-2 font-mono text-[11px] text-ink-3">
                        {log.details ? JSON.stringify(log.details) : "-"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
