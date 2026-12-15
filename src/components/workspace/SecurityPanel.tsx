"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertOctagonIcon,
  CheckCircle2Icon,
  ExternalLinkIcon,
  Loader2Icon,
  RefreshCwIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  WandSparklesIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  buildSecurityFixPrompt,
  type SecurityFinding,
  type SecurityScanReport,
} from "@/lib/security-scanner";
import { cn } from "@/lib/utils";

export interface SecurityPanelProps {
  projectId: string;
  compact?: boolean;
  autoRun?: boolean;
  onFixIssue?: (prompt: string) => void;
  onReportLoaded?: (report: SecurityScanReport) => void;
}

export function SecurityPanel({
  projectId,
  compact = false,
  autoRun = true,
  onFixIssue,
  onReportLoaded,
}: SecurityPanelProps) {
  const [report, setReport] = React.useState<SecurityScanReport | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [includePii, setIncludePii] = React.useState(false);

  const runScan = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = includePii ? "?pii=1" : "";
      const res = await fetch(
        `/api/vcaas/security-scan/${encodeURIComponent(projectId)}${qs}`,
        { cache: "no-store" }
      );
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        data?: SecurityScanReport;
        error?: string;
      } | null;
      if (!res.ok || !json?.ok || !json.data) {
        setError(json?.error || `Security scan failed (${res.status})`);
        return;
      }
      setReport(json.data);
      onReportLoaded?.(json.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Security scan failed");
    } finally {
      setLoading(false);
    }
  }, [projectId, includePii, onReportLoaded]);

  React.useEffect(() => {
    if (autoRun) {
      void runScan();
    }
  }, [autoRun, runScan]);

  const findings = report?.findings ?? [];
  const critical = report?.criticalCount ?? 0;
  const warnings = report?.warningCount ?? 0;

  return (
    <div className={cn("space-y-3", compact ? "" : "max-w-4xl pb-8")}>
      {/* Summary Header */}
      <div
        className={cn(
          "flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5",
          critical > 0
            ? "border-rose-500/35 bg-rose-500/[0.05]"
            : warnings > 0
            ? "border-amber-500/35 bg-amber-500/[0.05]"
            : "border-emerald-500/30 bg-emerald-500/[0.04]"
        )}
      >
        <div className="flex items-start gap-2.5">
          {loading && !report ? (
            <Loader2Icon className="mt-0.5 size-4 animate-spin text-muted-foreground" />
          ) : critical > 0 ? (
            <ShieldAlertIcon className="mt-0.5 size-4 shrink-0 text-rose-600 dark:text-rose-400" />
          ) : (
            <ShieldCheckIcon className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          )}
          <div>
            <p className="text-sm font-semibold">
              {loading && !report
                ? "Running pre-publish security scan…"
                : !report
                ? "Pre-publish Security Center"
                : critical > 0
                ? `${critical} critical issue${critical === 1 ? "" : "s"} found`
                : warnings > 0
                ? `${warnings} warning${warnings === 1 ? "" : "s"} to review`
                : "Security checks passed"}
            </p>
            <p className="text-xs text-muted-foreground">
              {report
                ? `${report.scannedFiles} file${report.scannedFiles === 1 ? "" : "s"} audited · Score ${report.score}/100${report.suppressedCount ? ` · ${report.suppressedCount} suppressed by Security Memory` : ""}`
                : "Checks hardcoded keys, NEXT_PUBLIC_ leaks, unauthenticated mutations, raw SQL, XSS sinks, and missing secrets."}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border/70 bg-background/80 px-2 py-1 text-[11px] text-muted-foreground">
            <input
              type="checkbox"
              checked={includePii}
              onChange={(e) => setIncludePii(e.target.checked)}
              className="size-3 accent-violet-600"
            />
            PII audit
          </label>
          {!compact && (
            <Button variant="outline" size="sm" asChild className="h-7 gap-1 text-xs">
              <Link href="/security">
                Org Insights
                <ExternalLinkIcon className="size-3" />
              </Link>
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loading}
            onClick={() => void runScan()}
            className="h-7 gap-1.5 text-xs"
          >
            <RefreshCwIcon className={cn("size-3", loading && "animate-spin")} />
            {report ? "Re-scan" : "Scan now"}
          </Button>
        </div>
      </div>

      {error ? (
        <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </p>
      ) : null}

      {/* Findings List */}
      {report && findings.length === 0 ? (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.03] px-3.5 py-3 text-xs text-emerald-700 dark:text-emerald-300">
          <CheckCircle2Icon className="size-4 shrink-0" />
          <span>No exposed secrets, raw SQL interpolations, unguarded mutations, or missing secrets detected.</span>
        </div>
      ) : null}

      {findings.length > 0 ? (
        <div className={cn("space-y-2", compact && "max-h-56 overflow-y-auto pr-1")}>
          {findings.map((finding: SecurityFinding) => (
            <div
              key={finding.id}
              className="rounded-xl border border-border/70 bg-background/80 p-3 text-xs space-y-1.5"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase",
                        finding.severity === "critical"
                          ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                          : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                      )}
                    >
                      <AlertOctagonIcon className="size-2.5" />
                      {finding.severity}
                    </span>
                    <span className="font-semibold text-foreground">{finding.title}</span>
                  </div>
                  <p className="mt-1 text-muted-foreground">{finding.description}</p>
                  <p className="mt-1 font-mono text-[11px] text-muted-foreground">
                    {finding.file}:{finding.line}
                  </p>
                </div>

                {onFixIssue ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => onFixIssue(buildSecurityFixPrompt(finding))}
                    className="h-7 shrink-0 gap-1 text-[11px]"
                  >
                    <WandSparklesIcon className="size-3" />
                    Fix with AI
                  </Button>
                ) : null}
              </div>

              {finding.snippet ? (
                <pre className="overflow-x-auto rounded-lg bg-muted/60 px-2.5 py-1.5 font-mono text-[11px] text-foreground/85">
                  {finding.snippet}
                </pre>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
