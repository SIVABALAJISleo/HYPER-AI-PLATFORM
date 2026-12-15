"use client";

import React, { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { KeyRound, Loader2, MailWarning } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { AuthShell } from "@/components/auth/AuthShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawRedirect = searchParams.get("redirect") || "/";
  const redirectTo = rawRedirect.startsWith("/") && !rawRedirect.startsWith("//") ? rawRedirect : "/";
  const suspended = searchParams.get("error") === "suspended";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(
    suspended ? "Your account has been suspended by an administrator." : null
  );
  const [needsVerification, setNeedsVerification] = useState(false);
  const [ssoBusy, setSsoBusy] = useState(false);

  const handleEnterpriseSso = async () => {
    if (!email.trim() || ssoBusy) {
      setErrorMsg("Enter your corporate work email first to look up SAML SSO.");
      return;
    }
    setErrorMsg(null);
    setSsoBusy(true);
    try {
      const res = await fetch("/api/enterprise/sso/initiate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        data?: { redirectUrl?: string };
      } | null;
      if (!res.ok || !json?.ok || !json.data?.redirectUrl) {
        setErrorMsg(json?.error || "Enterprise SAML SSO is not enabled for that email domain.");
        return;
      }
      window.location.href = json.data.redirectUrl;
    } finally {
      setSsoBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg(null);
    setNeedsVerification(false);
    setSubmitting(true);

    try {
      const { error } = await authClient.signIn.email({
        email: email.trim(),
        password,
        callbackURL: redirectTo,
      });

      if (error) {
        const msg = error.message || "Invalid email or password.";
        setErrorMsg(msg);
        if (error.status === 403 || /verif/i.test(msg)) {
          setNeedsVerification(true);
        }
        return;
      }

      router.push(redirectTo);
      router.refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to sign in.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      title="Sign in"
      subtitle="Access your projects, AI builds, and starter credits."
      footer={
        <>
          New here?{" "}
          <Link href="/signup" className="font-medium text-ink underline-offset-4 hover:underline">
            Create an account
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg ? (
          <div className="rounded-xl border border-destructive/25 bg-destructive/5 px-3.5 py-2.5 text-sm text-destructive">
            <p>{errorMsg}</p>
            {needsVerification ? (
              <Link
                href={`/verify-email?email=${encodeURIComponent(email.trim())}`}
                className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium underline underline-offset-4"
              >
                <MailWarning className="size-3.5" />
                Resend verification link
              </Link>
            ) : null}
          </div>
        ) : null}

        <div className="space-y-1.5">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            required
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={submitting}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="password">Password</Label>
          <PasswordInput
            id="password"
            autoComplete="current-password"
            required
            placeholder="••••••••"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={submitting}
          />
        </div>

        <Button type="submit" className="w-full" disabled={submitting || ssoBusy}>
          {submitting ? (
            <>
              <Loader2 className="mr-2 size-4 animate-spin" />
              Signing in...
            </>
          ) : (
            "Sign in"
          )}
        </Button>

        <Button
          type="button"
          variant="outline"
          className="w-full gap-2"
          disabled={submitting || ssoBusy}
          onClick={() => void handleEnterpriseSso()}
        >
          {ssoBusy ? <Loader2 className="size-4 animate-spin" /> : <KeyRound className="size-4" />}
          Continue with Enterprise SSO (SAML / OIDC)
        </Button>

        <div className="pt-1 text-right">
          <Link
            href="/verify-email"
            className="text-xs text-ink-3 underline-offset-4 hover:text-ink hover:underline"
          >
            Need to verify your email?
          </Link>
        </div>
      </form>
    </AuthShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-surface-base" />}>
      <LoginForm />
    </Suspense>
  );
}
