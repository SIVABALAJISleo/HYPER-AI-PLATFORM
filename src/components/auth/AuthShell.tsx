"use client";

import React from "react";
import { Logo } from "@/components/brand/Logo";
import { BRAND } from "@/lib/brand";

interface AuthShellProps {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export function AuthShell({ title, subtitle, children, footer }: AuthShellProps) {
  return (
    <div className="min-h-[calc(100vh-148px)] bg-surface-base flex flex-col justify-between px-4 py-8 sm:px-6">
      <div className="mx-auto w-full max-w-md pt-4">
        <div className="mb-8 flex items-center justify-between">
          <Logo />
          <span className="text-xs font-medium tracking-wide text-ink-3">{BRAND.studioName}</span>
        </div>

        <div className="rounded-2xl border border-hairline bg-surface-2 p-6 shadow-card sm:p-8">
          <div className="mb-6">
            <h1 className="text-xl font-semibold tracking-tight text-ink">{title}</h1>
            <p className="mt-1.5 text-sm text-ink-3">{subtitle}</p>
          </div>
          {children}
        </div>

        {footer ? (
          <div className="mt-5 text-center text-sm text-ink-3">{footer}</div>
        ) : null}
      </div>

      <p className="mt-10 text-center text-xs text-ink-4">
        {BRAND.name} &mdash; Protected multi-tenant workspace
      </p>
    </div>
  );
}
