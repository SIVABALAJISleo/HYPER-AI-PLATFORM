/**
 * Account/workspace credit and project limit helpers.
 * Pure (no React, no fetch) so the client layer and the tests share it.
 */
import type { VcaasErrorDetails } from "@/lib/vcaas-errors";

export const TOTALUM_UPGRADE_URL = "/pricing";

/** Raised on `window` by the platform client; `<TotalumLimitModal>` answers it. */
export const TOTALUM_LIMIT_EVENT = "totalum:account-limit";

export type TotalumLimit =
    | { kind: "credits" }
    | { kind: "projects"; details?: VcaasErrorDetails };

/** Upstream codes that mean the workspace/engine account is out of credits. */
const ACCOUNT_CREDITS = new Set(["INSUFFICIENT_CREDITS", "VCAAS_INSUFFICIENT_CREDITS"]);

/**
 * Which account limit a failed `/api/vcaas/*` envelope hit, or null.
 * Only upstream account-level codes count (`upstreamCode`): a per-project credit
 * cap (`PROJECT_CREDIT_LIMIT_REACHED`) or an app's own credit gate stays inline.
 */
export function totalumLimitOf(payload: {
    ok?: boolean;
    code?: string;
    upstreamCode?: string;
    details?: VcaasErrorDetails;
} | null | undefined): TotalumLimit | null {
    if (!payload || payload.ok !== false) return null;
    const upstream = payload.upstreamCode?.toUpperCase();
    if (upstream === "MAX_PROJECTS_REACHED") return { kind: "projects", details: payload.details };
    if (upstream && ACCOUNT_CREDITS.has(upstream)) return { kind: "credits" };
    return null;
}

/** "2 of 2 projects", or null when upstream sent no usable numbers. */
export function projectUsage(details?: VcaasErrorDetails): string | null {
    const used = details?.projectsUsed;
    const max = details?.maxProjects;
    if (typeof used !== "number" || typeof max !== "number") return null;
    return `${used} of ${max} project${max === 1 ? "" : "s"}`;
}

export function totalumLimitCopy(limit: TotalumLimit): { title: string; description: string; usage: string | null } {
    if (limit.kind === "projects") {
        return {
            title: "Project limit reached",
            description:
                "Your HYPER AI PLATFORM plan has reached its project limit. Upgrade your HYPER plan to create more projects.",
            usage: projectUsage(limit.details),
        };
    }
    return {
        title: "Out of HYPER credits",
        description:
            "Your HYPER AI PLATFORM credits are exhausted. Buy HYPER credits or upgrade your HYPER plan, then try again. Nothing you've built is lost.",
        usage: null,
    };
}

/** Tell the modal, if this response hit an account limit. Never changes the response. */
export function signalTotalumLimit(payload: Parameters<typeof totalumLimitOf>[0]): void {
    if (typeof window === "undefined") return;
    const limit = totalumLimitOf(payload);
    if (limit) window.dispatchEvent(new CustomEvent<TotalumLimit>(TOTALUM_LIMIT_EVENT, { detail: limit }));
}
