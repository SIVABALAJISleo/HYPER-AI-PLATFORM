"use client";

import * as React from "react";
import Link from "next/link";
import { ExternalLinkIcon, GlobeIcon, LockIcon, PartyPopperIcon, ShieldAlertIcon, SparklesIcon } from "lucide-react";
import { CopyButton, Modal, StatusPill } from "@/components/primitives";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/i18n";
import { TEMPLATE_CATEGORIES } from "@/lib/hyper-templates";
import { toAbsoluteProjectUrl } from "@/lib/project-status";
import { toast } from "sonner";

/**
 * ═══ "YOUR PROJECT IS LIVE" ═════════════════════════════════════════════════
 *
 * The one moment in the workspace that deserves a dialog rather than a toast: the
 * project has just become something the world can open, and the ADDRESS is the thing
 * the user now needs — to click, to copy, to send to somebody.
 *
 * ⚠️ IT IS ONLY EVER SHOWN FOR A PUBLISH WE WATCHED FINISH. Not on load, not from a
 * stored flag: the deploy watcher opens it on the transition to `success`. A modal
 * that appeared because a `deployment.status` field happened to read `success` would
 * greet every reload of a published project with a celebration of something that
 * happened last week — and would interrupt whatever the user actually came to do.
 *
 * ⚠️ AND ONLY FOR A PUBLISH. The other three operations (rebuild, pull, restart) put
 * the project back the way it was; there is nothing to announce and nothing to share,
 * so they settle with a toast. See `OperationBanner` for the part they do share.
 *
 * ── WHY THE URL IS THE CONTENT AND NOT A LINE OF PROSE ──────────────────────
 *
 * ⚠️ IT WRAPS, IT DOES NOT TRUNCATE. A custom domain clipped mid-word is the one
 * thing an address must never be — this is a value to be read and checked, and a
 * `…` in the middle of it makes the dialog useless for the only job it has.
 */
export function PublishedModal({
    open,
    onOpenChange,
    host,
    projectId,
    /** Opens the custom-domain dialog. Absent ⇒ the row is not offered. */
    onOpenDomain,
    /** `true` when a custom domain is already serving this project. */
    hasCustomDomain = false,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** Hostname without a scheme, e.g. `my-app.totalum-project.com`. */
    host: string;
    projectId?: string;
    onOpenDomain?: () => void;
    hasCustomDomain?: boolean;
}) {
    const t = useT();
    const url = toAbsoluteProjectUrl(host) || `https://${host}`;
    const [isPublic, setIsPublic] = React.useState(false);
    const [visibility, setVisibility] = React.useState<"public" | "workspace">("public");
    const [workspaceInternalOnly, setWorkspaceInternalOnly] = React.useState(false);
    const [category, setCategory] = React.useState("SaaS & Dashboards");
    const [savingShowcase, setSavingShowcase] = React.useState(false);
    const [policyBlockedMsg, setPolicyBlockedMsg] = React.useState<string | null>(null);

    React.useEffect(() => {
        if (!open || !projectId) return;
        let cancelled = false;
        void (async () => {
            try {
                const res = await fetch(`/api/showcase?projectId=${encodeURIComponent(projectId)}`, { cache: "no-store" });
                const json = (await res.json().catch(() => null)) as {
                    ok?: boolean;
                    data?: {
                        isPublic?: boolean;
                        visibility?: "public" | "workspace";
                        workspaceInternalOnly?: boolean;
                        category?: string | null;
                    } | null;
                } | null;
                if (!cancelled && res.ok && json?.ok && json.data) {
                    setIsPublic(Boolean(json.data.isPublic));
                    setVisibility(json.data.visibility === "workspace" ? "workspace" : "public");
                    setWorkspaceInternalOnly(Boolean(json.data.workspaceInternalOnly));
                    if (json.data.category) setCategory(json.data.category);
                }
            } catch {
                // ignore
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [open, projectId]);

    const updateShowcase = async (
        nextPublic: boolean,
        nextCategory: string,
        nextVisibility: "public" | "workspace" = visibility
    ) => {
        if (!projectId) return;
        setSavingShowcase(true);
        try {
            const effectivePublic = nextVisibility === "workspace" ? false : nextPublic;
            const res = await fetch("/api/showcase", {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    projectId,
                    isPublic: effectivePublic,
                    visibility: nextVisibility,
                    category: nextCategory,
                }),
            });
            const json = (await res.json().catch(() => null)) as { error?: string; code?: string } | null;
            if (res.ok) {
                setPolicyBlockedMsg(null);
                setIsPublic(effectivePublic);
                setVisibility(nextVisibility);
                setCategory(nextCategory);
                toast.success(
                    nextVisibility === "workspace"
                        ? "Restricted to Workspace-Only internal access"
                        : effectivePublic
                        ? "Published to Community Showcase!"
                        : "Visibility settings updated"
                );
            } else {
                if (res.status === 409 && json?.code === "POLICY_APPROVAL_REQUIRED") {
                    setPolicyBlockedMsg(json.error || "Blocked by Organization security policy. Approval queued in Org Action Center.");
                }
                toast.error(json?.error || "Could not update publishing settings.");
            }
        } catch {
            toast.error("Could not update publishing settings.");
        } finally {
            setSavingShowcase(false);
        }
    };

    return (
        <Modal
            open={open}
            onOpenChange={onOpenChange}
            size="md"
            title={t("workspace.published.title")}
            description={t("workspace.published.description")}
            headerAside={
                <StatusPill tone="success" dot>
                    {t("workspace.deploy.live")}
                </StatusPill>
            }
            footer={
                <>
                    <Button variant="outline" onClick={() => onOpenChange(false)}>
                        {t("common.close")}
                    </Button>
                    {/*
                      ⚠️ THE PRIMARY ACTION IS OPENING IT, and it is a real anchor with
                      `target="_blank"` rather than a handler. A `window.open` from a
                      click inside a dialog is the shape pop-up blockers refuse, and
                      being refused HERE — at the one moment the product has something
                      to show off — is the worst possible place for it.
                    */}
                    <Button asChild className="gap-2">
                        <a href={url} target="_blank" rel="noopener noreferrer">
                            <ExternalLinkIcon className="size-4" aria-hidden />
                            {t("workspace.published.open")}
                        </a>
                    </Button>
                </>
            }
        >
            <div className="space-y-4">
                <section className="border-success/30 bg-success-subtle/50 rounded-xl border p-4">
                    <p className="text-success-subtle-foreground flex items-center gap-1.5 text-2xs font-medium tracking-wider uppercase">
                        <PartyPopperIcon className="size-3.5" aria-hidden />
                        {t("workspace.published.urlLabel")}
                    </p>

                    <div className="mt-2 flex items-start gap-2">
                        <p className="min-w-0 flex-1 font-mono text-sm break-all">{host}</p>
                        <CopyButton value={url} size="icon" className="shrink-0" />
                    </div>
                </section>

                <p className="text-muted-foreground text-xs leading-relaxed text-pretty">
                    {t("workspace.published.note")}
                </p>

                {projectId ? (
                    <section className="rounded-xl border p-3.5 space-y-3 bg-surface-sunken/40">
                        {/* Workspace-Only Internal Publishing Gate */}
                        <div className="flex items-center justify-between gap-3 border-b pb-3">
                            <div className="flex items-start gap-2.5 min-w-0">
                                <LockIcon className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
                                <div>
                                    <Label htmlFor="publish-internal-gate" className="text-sm font-medium cursor-pointer">
                                        Workspace-Only Internal Gate
                                    </Label>
                                    <p className="text-xs text-muted-foreground">
                                        {workspaceInternalOnly
                                            ? "Enforced org-wide by workspace policy (members only)."
                                            : "Restrict visibility to signed-in workspace members instead of public listing."}
                                    </p>
                                </div>
                            </div>
                            <Switch
                                id="publish-internal-gate"
                                checked={visibility === "workspace" || workspaceInternalOnly}
                                disabled={savingShowcase || workspaceInternalOnly}
                                onCheckedChange={(checked) =>
                                    void updateShowcase(checked ? false : isPublic, category, checked ? "workspace" : "public")
                                }
                            />
                        </div>

                        <div className="flex items-center justify-between gap-3">
                            <div className="flex items-start gap-2.5 min-w-0">
                                <SparklesIcon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                                <div>
                                    <Label htmlFor="publish-showcase-toggle" className="text-sm font-medium cursor-pointer">
                                        Publish to Showcase
                                    </Label>
                                    <p className="text-xs text-muted-foreground">
                                        Let other builders discover and remix your project in one click.
                                    </p>
                                </div>
                            </div>
                            <Switch
                                id="publish-showcase-toggle"
                                checked={isPublic && visibility !== "workspace" && !workspaceInternalOnly}
                                disabled={savingShowcase || visibility === "workspace" || workspaceInternalOnly}
                                onCheckedChange={(checked) => void updateShowcase(checked, category, "public")}
                            />
                        </div>
                        {policyBlockedMsg ? (
                            <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-2.5 text-xs text-amber-800 dark:text-amber-200 space-y-1">
                                <p className="flex items-start gap-1.5 font-medium">
                                    <ShieldAlertIcon className="mt-0.5 size-3.5 shrink-0" />
                                    {policyBlockedMsg}
                                </p>
                                <Link href="/security?tab=org" className="inline-block underline font-medium">
                                    Open Organization Action Center to review &amp; approve →
                                </Link>
                            </div>
                        ) : null}

                        {isPublic ? (
                            <div className="flex items-center justify-between gap-2 border-t pt-2.5">
                                <Label htmlFor="showcase-category" className="text-xs text-muted-foreground">
                                    Category
                                </Label>
                                <select
                                    id="showcase-category"
                                    value={category}
                                    disabled={savingShowcase}
                                    onChange={(e) => void updateShowcase(isPublic, e.target.value)}
                                    className="h-8 rounded-lg border bg-background px-2.5 text-xs"
                                >
                                    {TEMPLATE_CATEGORIES.filter((c) => c !== "All").map((cat) => (
                                        <option key={cat} value={cat}>
                                            {cat}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        ) : null}
                    </section>
                ) : null}

                {/*
                  ⚠️ THE DOMAIN OFFER IS SUPPRESSED ONCE THERE IS ONE. Suggesting a
                  custom domain to somebody whose custom domain is the address they are
                  looking at is the product not reading its own screen.
                */}
                {onOpenDomain && !hasCustomDomain ? (
                    <button
                        type="button"
                        onClick={() => {
                            onOpenChange(false);
                            onOpenDomain();
                        }}
                        className="group hover:border-border-strong hover:bg-accent/40 focus-visible:ring-ring flex w-full items-center gap-3 rounded-xl border p-3 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none"
                    >
                        <span
                            aria-hidden
                            className="bg-primary-subtle text-primary grid size-9 shrink-0 place-items-center rounded-lg"
                        >
                            <GlobeIcon className="size-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                            <span className="block text-sm font-medium">
                                {t("workspace.deploy.customDomain")}
                            </span>
                            <span className="text-muted-foreground block text-xs">
                                {t("workspace.deploy.customDomainHint")}
                            </span>
                        </span>
                    </button>
                ) : null}
            </div>
        </Modal>
    );
}
