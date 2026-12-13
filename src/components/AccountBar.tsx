"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Coins, LogOut, Shield } from "lucide-react";
import { authClient } from "@/lib/auth-client";

interface AccountSummary {
  id: string;
  name: string;
  email: string;
  role: string;
  emailVerified: boolean;
  creditsBalance: number;
  freeCreditsGranted: boolean;
}

export function AccountBar() {
  const router = useRouter();
  const [account, setAccount] = useState<AccountSummary | null>(null);
  const [signingOut, setSigningOut] = useState(false);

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

  useEffect(() => {
    void loadAccount();
    const onRefresh = () => void loadAccount();
    window.addEventListener("focus", onRefresh);
    window.addEventListener("creable:refresh-account", onRefresh);
    return () => {
      window.removeEventListener("focus", onRefresh);
      window.removeEventListener("creable:refresh-account", onRefresh);
    };
  }, [loadAccount]);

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

  return (
    <div className="ml-1 flex items-center gap-1.5">
      <span
        title="Available account credits"
        className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium tabular-nums ${
          isLow
            ? "border-destructive/30 bg-destructive/10 text-destructive"
            : "border-hairline bg-surface-2 text-ink"
        }`}
      >
        <Coins className="size-3.5 text-ink-3" />
        {account.creditsBalance.toFixed(2)} credits
      </span>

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
    </div>
  );
}
