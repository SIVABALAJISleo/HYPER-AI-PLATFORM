"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, Loader2, MailCheck } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { AuthShell } from "@/components/auth/AuthShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

function VerifyEmailContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialEmail = searchParams.get("email") || "";
  const initialSent = searchParams.get("sent") === "1";

  const sessionState = authClient.useSession() as unknown as {
    data?: { user?: { email?: string; emailVerified?: boolean } } | null;
    isPending?: boolean;
  };
  const sessionUser = sessionState?.data?.user;
  const isPending = Boolean(sessionState?.isPending);

  const [email, setEmail] = useState(initialEmail);
  const [sending, setSending] = useState(false);
  const [sentNotice, setSentNotice] = useState<string | null>(
    initialSent
      ? "Verification link sent. Open the link in your email to activate your workspace."
      : null
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!email && sessionUser?.email) {
      setEmail(sessionUser.email);
    }
  }, [email, sessionUser?.email]);

  const handleResend = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetEmail = email.trim();
    if (!targetEmail || sending) return;

    setSending(true);
    setErrorMsg(null);
    setSentNotice(null);

    try {
      const { error } = await authClient.sendVerificationEmail({
        email: targetEmail,
        callbackURL: "/",
      });
      if (error) {
        setErrorMsg(error.message || "Could not send verification email.");
        return;
      }
      setSentNotice(`Verification email sent to ${targetEmail}. Check your inbox.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to send verification email.");
    } finally {
      setSending(false);
    }
  };

  const handleSignOut = async () => {
    await authClient.signOut({});
    router.push("/login");
    router.refresh();
  };

  if (!isPending && sessionUser?.emailVerified) {
    return (
      <AuthShell
        title="Email verified"
        subtitle="Your account is verified and starter credits are active."
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-900">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" />
            <div>
              Signed in as <span className="font-medium">{sessionUser.email}</span>.
            </div>
          </div>
          <Button asChild className="w-full">
            <Link href="/">Open Workspace</Link>
          </Button>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Verify your email"
      subtitle="Email verification is required before building apps or using starter credits."
      footer={
        <>
          <Link href="/login" className="font-medium text-ink underline-offset-4 hover:underline">
            Back to sign in
          </Link>
          {sessionUser ? (
            <>
              {" "}
              &middot;{" "}
              <button
                type="button"
                onClick={handleSignOut}
                className="font-medium text-ink underline-offset-4 hover:underline"
              >
                Sign out
              </button>
            </>
          ) : null}
        </>
      }
    >
      <form onSubmit={handleResend} className="space-y-4">
        {sentNotice ? (
          <div className="flex items-start gap-2.5 rounded-xl border border-hairline bg-surface-1 px-3.5 py-3 text-sm text-ink-2">
            <MailCheck className="mt-0.5 size-4 shrink-0 text-brand" />
            <span>{sentNotice}</span>
          </div>
        ) : null}

        {errorMsg ? (
          <div className="rounded-xl border border-destructive/25 bg-destructive/5 px-3.5 py-2.5 text-sm text-destructive">
            {errorMsg}
          </div>
        ) : null}

        <div className="space-y-1.5">
          <Label htmlFor="verify-email">Account email</Label>
          <Input
            id="verify-email"
            type="email"
            required
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={sending}
          />
        </div>

        <Button type="submit" className="w-full" disabled={sending || !email.trim()}>
          {sending ? (
            <>
              <Loader2 className="mr-2 size-4 animate-spin" />
              Sending...
            </>
          ) : (
            "Resend verification email"
          )}
        </Button>
      </form>
    </AuthShell>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-surface-base" />}>
      <VerifyEmailContent />
    </Suspense>
  );
}
