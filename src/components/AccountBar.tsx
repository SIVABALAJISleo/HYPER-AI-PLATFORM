"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Check,
  ChevronDown,
  Coins,
  Copy,
  LogOut,
  Plus,
  Shield,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { Modal } from "@/components/primitives";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  plan: string;
  role: "owner" | "admin" | "editor" | "viewer";
  ownerUserId: string;
  memberCount: number;
}

interface WorkspaceMemberItem {
  id: string;
  userId: string;
  role: "owner" | "admin" | "editor" | "viewer";
  name: string;
  email: string;
}

interface AccountSummary {
  id: string;
  name: string;
  email: string;
  role: string;
  emailVerified: boolean;
  creditsBalance: number;
  rolloverCreditsBalance?: number;
  monthlyCreditsGrant?: number;
  plan?: string;
  freeCreditsGranted: boolean;
  activeWorkspaceId?: string | null;
  workspaces?: WorkspaceSummary[];
}

export function AccountBar() {
  const router = useRouter();
  const [account, setAccount] = useState<AccountSummary | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [teamModalOpen, setTeamModalOpen] = useState(false);
  const [members, setMembers] = useState<WorkspaceMemberItem[]>([]);
  const [newWsName, setNewWsName] = useState("");
  const [creatingWs, setCreatingWs] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"admin" | "editor" | "viewer">("editor");
  const [inviting, setInviting] = useState(false);
  const [lastInviteUrl, setLastInviteUrl] = useState<string | null>(null);

  const loadAccount = useCallback(async () => {
    try {
      const res = await fetch("/api/account/me", { cache: "no-store" });
      if (!res.ok) {
        setAccount(null);
        return;
      }
      const json = (await res.json()) as { ok?: boolean; data?: AccountSummary };
      if (json.ok && json.data) {
        setAccount(json.data);
      }
    } catch {
      // Non-fatal in header
    }
  }, []);

  const loadWorkspaceMembers = useCallback(async (workspaceId?: string | null) => {
    if (!workspaceId) return;
    try {
      const res = await fetch(`/api/workspaces?workspaceId=${encodeURIComponent(workspaceId)}`, {
        cache: "no-store",
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        data?: { members?: WorkspaceMemberItem[] };
      } | null;
      if (res.ok && json?.ok && json.data?.members) {
        setMembers(json.data.members);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadAccount();
    const onRefresh = () => void loadAccount();
    const onOpenSwitcher = () => {
      if (account) setTeamModalOpen(true);
      else router.push("/login");
    };
    window.addEventListener("focus", onRefresh);
    window.addEventListener("creable:refresh-account", onRefresh);
    window.addEventListener("hyper:open-workspace-switcher", onOpenSwitcher);
    return () => {
      window.removeEventListener("focus", onRefresh);
      window.removeEventListener("creable:refresh-account", onRefresh);
      window.removeEventListener("hyper:open-workspace-switcher", onOpenSwitcher);
    };
  }, [loadAccount, account, router]);

  // Auto-accept team invite token from URL (?invite=...) if signed in
  useEffect(() => {
    if (!account) return;
    const params = new URLSearchParams(window.location.search);
    const token = params.get("invite")?.trim();
    if (!token) return;
    void (async () => {
      const res = await fetch("/api/workspaces/invites", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      if (res.ok) {
        toast.success("Joined team workspace!");
        params.delete("invite");
        const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ""}`;
        window.history.replaceState({}, "", nextUrl);
        await loadAccount();
        router.refresh();
      }
    })();
  }, [account, loadAccount, router]);

  useEffect(() => {
    if (teamModalOpen && account?.activeWorkspaceId) {
      void loadWorkspaceMembers(account.activeWorkspaceId);
    }
  }, [teamModalOpen, account?.activeWorkspaceId, loadWorkspaceMembers]);

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await authClient.signOut({});
      router.push("/login");
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  };

  const handleSwitchWorkspace = async (workspaceId: string) => {
    setMenuOpen(false);
    const res = await fetch("/api/workspaces", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "switch", workspaceId }),
    });
    if (res.ok) {
      toast.success("Switched workspace");
      await loadAccount();
      window.dispatchEvent(new Event("creable:refresh-account"));
      router.refresh();
    }
  };

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newWsName.trim();
    if (name.length < 2 || creatingWs) return;
    setCreatingWs(true);
    try {
      const res = await fetch("/api/workspaces", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create", name }),
      });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !json?.ok) {
        toast.error(json?.error || "Could not create workspace.");
        return;
      }
      setNewWsName("");
      toast.success(`Workspace "${name}" created`);
      await loadAccount();
      await loadWorkspaceMembers(account?.activeWorkspaceId);
      router.refresh();
    } finally {
      setCreatingWs(false);
    }
  };

  const handleInviteMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!account?.activeWorkspaceId || !inviteEmail.trim() || inviting) return;
    setInviting(true);
    setLastInviteUrl(null);
    try {
      const res = await fetch("/api/workspaces/invites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workspaceId: account.activeWorkspaceId,
          email: inviteEmail.trim(),
          role: inviteRole,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        data?: { status?: string; inviteUrl?: string };
        error?: string;
      } | null;
      if (!res.ok || !json?.ok) {
        toast.error(json?.error || "Could not invite collaborator.");
        return;
      }
      setInviteEmail("");
      if (json.data?.inviteUrl) setLastInviteUrl(json.data.inviteUrl);
      toast.success(
        json.data?.status === "added"
          ? "Collaborator added to workspace!"
          : "Invite link created!"
      );
      await loadWorkspaceMembers(account.activeWorkspaceId);
      await loadAccount();
    } finally {
      setInviting(false);
    }
  };

  const handleUpdateRole = async (memberUserId: string, role: "admin" | "editor" | "viewer") => {
    if (!account?.activeWorkspaceId) return;
    const res = await fetch("/api/workspaces", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "updateRole",
        workspaceId: account.activeWorkspaceId,
        memberUserId,
        role,
      }),
    });
    if (res.ok) {
      toast.success("Member role updated");
      await loadWorkspaceMembers(account.activeWorkspaceId);
    }
  };

  const handleRemoveMember = async (memberUserId: string) => {
    if (!account?.activeWorkspaceId) return;
    const res = await fetch("/api/workspaces", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "removeMember",
        workspaceId: account.activeWorkspaceId,
        memberUserId,
      }),
    });
    if (res.ok) {
      toast.success("Member removed");
      await loadWorkspaceMembers(account.activeWorkspaceId);
      await loadAccount();
    }
  };

  if (!account) {
    return (
      <Link
        href="/login"
        className="ml-1 inline-flex h-8 items-center rounded-lg bg-primary px-3 text-sm text-primary-foreground transition-opacity hover:opacity-90"
      >
        Sign in
      </Link>
    );
  }

  const isLow = account.creditsBalance <= 0;
  const workspaces = account.workspaces || [];
  const activeWs =
    workspaces.find((w) => w.id === account.activeWorkspaceId) || workspaces[0] || null;
  const canManageTeam = activeWs?.role === "owner" || activeWs?.role === "admin";

  return (
    <div className="relative ml-1 flex items-center gap-1.5">
      {activeWs && (
        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-hairline bg-surface-2 px-2.5 text-xs font-medium text-ink transition-colors hover:bg-black/5"
          >
            <Users className="size-3.5 text-ink-3" />
            <span className="max-w-[120px] truncate">{activeWs.name}</span>
            <ChevronDown className="size-3 text-ink-4" />
          </button>

          {menuOpen && (
            <div className="absolute right-0 top-full z-50 mt-1.5 w-64 rounded-2xl border border-hairline bg-popover p-2 shadow-floating text-xs">
              <p className="px-2 py-1 text-[10px] font-semibold tracking-wider uppercase text-ink-4">
                Workspaces
              </p>
              <div className="space-y-0.5 max-h-48 overflow-y-auto">
                {workspaces.map((ws) => (
                  <button
                    key={ws.id}
                    type="button"
                    onClick={() => void handleSwitchWorkspace(ws.id)}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-colors ${
                      ws.id === activeWs.id ? "bg-muted font-medium text-ink" : "text-ink-2 hover:bg-muted/70"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate">{ws.name}</p>
                      <p className="text-[10px] text-ink-4">
                        {ws.role} · {ws.memberCount} member{ws.memberCount === 1 ? "" : "s"}
                      </p>
                    </div>
                    {ws.id === activeWs.id && <Check className="size-3.5 text-primary shrink-0" />}
                  </button>
                ))}
              </div>
              <div className="mt-2 border-t border-hairline pt-2 space-y-1">
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setTeamModalOpen(true);
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left font-medium text-ink hover:bg-muted"
                >
                  <UserPlus className="size-3.5 text-primary" />
                  Team &amp; Invites
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <span
        title={
          account.rolloverCreditsBalance && account.rolloverCreditsBalance > 0
            ? `Plan: ${account.plan || "free"} · Includes ${account.rolloverCreditsBalance.toFixed(2)} rolled-over credits`
            : `Plan: ${account.plan || "free"} · Available account credits`
        }
        className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium tabular-nums ${
          isLow
            ? "border-destructive/30 bg-destructive/10 text-destructive"
            : "border-hairline bg-surface-2 text-ink"
        }`}
      >
        <Coins className="size-3.5 text-ink-3" />
        {account.creditsBalance.toFixed(2)} credits
        {account.plan && account.plan !== "free" ? (
          <span className="rounded bg-primary/10 px-1 py-0.5 text-[10px] font-semibold uppercase text-primary">
            {account.plan}
          </span>
        ) : null}
      </span>

      <Link
        href="/security"
        title="Enterprise Security Insights, SSO & Governance"
        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-hairline bg-surface-2 px-2.5 text-xs font-medium text-ink transition-colors hover:bg-black/5"
      >
        <ShieldCheck className="size-3.5 text-emerald-600" />
        <span className="hidden md:inline">Security</span>
      </Link>

      {account.role === "admin" ? (
        <Link
          href="/admin"
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-hairline bg-surface-2 px-2.5 text-xs font-medium text-ink transition-colors hover:bg-black/5"
        >
          <Shield className="size-3.5 text-brand" />
          Admin
        </Link>
      ) : null}

      <button
        type="button"
        onClick={handleSignOut}
        disabled={signingOut}
        title="Sign out"
        className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-ink-2 transition-colors hover:bg-black/5 disabled:opacity-50"
      >
        <LogOut className="size-3.5" />
        <span className="hidden sm:inline">Sign out</span>
      </button>

      <Modal
        open={teamModalOpen}
        onOpenChange={setTeamModalOpen}
        size="md"
        title={activeWs ? `${activeWs.name} · Team & Roles` : "Workspace Team"}
        description="Create shared team workspaces, invite collaborators, and assign owner, admin, editor, or viewer roles."
      >
        <div className="space-y-5 text-sm">
          {/* Create New Team Workspace */}
          <form onSubmit={(e) => void handleCreateWorkspace(e)} className="flex gap-2">
            <input
              value={newWsName}
              onChange={(e) => setNewWsName(e.target.value)}
              placeholder="New team workspace name…"
              className="h-9 flex-1 rounded-lg border border-hairline bg-surface-base px-3 text-xs outline-none focus:ring-2 focus:ring-primary/30"
            />
            <Button type="submit" size="sm" disabled={newWsName.trim().length < 2 || creatingWs} className="gap-1.5 text-xs">
              <Plus className="size-3.5" />
              Create Team
            </Button>
          </form>

          {/* Invite Collaborator */}
          {canManageTeam && (
            <form onSubmit={(e) => void handleInviteMember(e)} className="space-y-2 rounded-xl border border-hairline p-3 bg-surface-sunken/40">
              <p className="text-xs font-semibold">Invite member to {activeWs?.name}</p>
              <div className="flex flex-wrap gap-2">
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="teammate@company.com"
                  className="h-8 min-w-[180px] flex-1 rounded-lg border border-hairline bg-background px-2.5 text-xs outline-none"
                />
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as "admin" | "editor" | "viewer")}
                  className="h-8 rounded-lg border border-hairline bg-background px-2 text-xs"
                >
                  <option value="editor">Editor (build &amp; publish)</option>
                  <option value="admin">Admin (manage members)</option>
                  <option value="viewer">Viewer (read-only)</option>
                </select>
                <Button type="submit" size="sm" disabled={inviting} className="h-8 text-xs">
                  {inviting ? "Sending…" : "Invite"}
                </Button>
              </div>
              {lastInviteUrl && (
                <div className="flex items-center justify-between gap-2 rounded-lg bg-background p-2 text-[11px] border border-hairline">
                  <span className="truncate font-mono text-muted-foreground">{lastInviteUrl}</span>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(lastInviteUrl);
                      toast.success("Invite link copied");
                    }}
                    className="inline-flex items-center gap-1 font-medium text-primary shrink-0"
                  >
                    <Copy className="size-3" /> Copy link
                  </button>
                </div>
              )}
            </form>
          )}

          {/* Workspace Quick Switch + Account Switch */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-muted-foreground">Switch Workspace</p>
            <div className="flex flex-wrap gap-1.5">
              {workspaces.map((ws) => (
                <button
                  key={ws.id}
                  type="button"
                  onClick={() => {
                    setTeamModalOpen(false);
                    void handleSwitchWorkspace(ws.id);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition ${
                    ws.id === activeWs?.id
                      ? "border-primary bg-primary/10 font-semibold text-primary"
                      : "border-hairline hover:bg-muted"
                  }`}
                >
                  {ws.name}
                  {ws.id === activeWs?.id && <Check className="size-3" />}
                </button>
              ))}
              <Link
                href="/login"
                onClick={() => setTeamModalOpen(false)}
                className="inline-flex items-center rounded-full border border-hairline px-3 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                Switch account →
              </Link>
            </div>
          </div>

          {/* Member List */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-muted-foreground">
              Members ({members.length})
            </p>
            <div className="divide-y divide-hairline rounded-xl border border-hairline">
              {members.map((m) => (
                <div key={m.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                  <div className="min-w-0">
                    <p className="font-medium truncate">
                      {m.name} {m.userId === account.id ? "(You)" : ""}
                    </p>
                    <p className="text-[11px] text-muted-foreground truncate">{m.role}</p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {canManageTeam && m.role !== "owner" ? (
                      <>
                        <select
                          aria-label={`Role for ${m.name}`}
                          value={m.role}
                          onChange={(e) =>
                            void handleUpdateRole(m.userId, e.target.value as "admin" | "editor" | "viewer")
                          }
                          className="h-7 rounded border border-hairline bg-background px-1.5 text-[11px]"
                        >
                          <option value="admin">admin</option>
                          <option value="editor">editor</option>
                          <option value="viewer">viewer</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => void handleRemoveMember(m.userId)}
                          className="p-1 text-rose-500 hover:bg-rose-500/10 rounded"
                          title="Remove member"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </>
                    ) : (
                      <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium capitalize">
                        {m.role}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
