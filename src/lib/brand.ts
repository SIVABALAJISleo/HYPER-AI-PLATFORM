/**
 * ═══ THE ONE PLACE THE PRODUCT IS NAMED ═══════════════════════════════════════
 *
 * Every user-facing mention of the product, the meta title, the storage key prefix and
 * the outbound links read from here, so rebranding this edition is an edit to this
 * file plus `src/app/icon.svg` and `src/components/brand/Logo.tsx`.
 */
export const BRAND = {
  /** The product name, as shown in the header, titles and dialogs. */
  name: "HYPER AI PLATFORM",
  /** Compact header wordmark lines matching the logo lockup. */
  wordmarkTitle: "HYPER",
  wordmarkSubtitle: "AI PLATFORM",
  /** Studio label displayed on auth and workspace shells. */
  studioName: "HYPER STUDIO",
  /** The hero heading on the home page. Keep it short: it is set at 48px. */
  tagline: "Build something you own",
  /** Placeholder of the main prompt box. */
  promptPlaceholder: "Ask HYPER AI PLATFORM to create a landing page for my…",
  /** `<title>` and `og:title`. */
  metaTitle: "HYPER AI PLATFORM",
  /** Search snippet: keep under ~160 characters. */
  metaDescription:
    "HYPER AI PLATFORM — Describe an app, watch the AI build a full-stack Next.js app live, edit it visually, and publish with one click.",
  docsUrl: "/docs",
  apiKeyUrl: "https://www.totalum.app/api",
} as const;

/** Prefix of every localStorage / sessionStorage key this app writes. */
export const STORAGE_PREFIX = "creable";
