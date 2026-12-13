export const BOTID_PROXY_PREFIX =
  "/149e9513-01fa-4fb0-aad4-566afd725d1b/2d206a39-8ed7-437e-a3be-862e0f06eea3";

export const MAX_AUTH_ADMIN_BODY_BYTES = 262_144; // 256 KB
export const MAX_API_JSON_BODY_BYTES = 4_500_000; // 4.5 MB (Vercel function limit)
export const MAX_UPLOAD_BODY_BYTES = 20_971_520; // 20 MB

const PREVIEW_FRAME_PREFIXES = ["/api/preview/", "/api/local-preview/", "/api/local-live/"];

const BLOCKED_EXACT_PREFIXES = [
  "/wp-admin",
  "/wp-login.php",
  "/wp-content",
  "/wp-includes",
  "/xmlrpc.php",
  "/phpmyadmin",
  "/pma",
  "/adminer",
  "/cgi-bin",
  "/vendor/phpunit",
  "/.git",
  "/.env",
  "/.svn",
  "/.hg",
  "/.aws",
  "/.ssh",
  "/.htaccess",
  "/.htpasswd",
  "/.npmrc",
  "/.dockerenv",
  "/.ds_store",
];

const BLOCKED_EXTENSION_RE = /\.(?:php|phtml|phar|asp|aspx|jsp|jspx|cgi|pl|sh|sql|bak|swp)$/i;

export function isBotIdProxyPath(pathname: string): boolean {
  return pathname === BOTID_PROXY_PREFIX || pathname.startsWith(`${BOTID_PROXY_PREFIX}/`);
}

export function isPreviewFrameRoute(pathname: string): boolean {
  return PREVIEW_FRAME_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

/**
 * Blocks common vulnerability-scanner and secret-leak probe paths before hitting
 * session lookup or database connections, while exempting preview/vcaas proxies.
 */
export function isBlockedProbePath(pathname: string): boolean {
  if (!pathname) return false;
  if (pathname.startsWith("/api/") || isBotIdProxyPath(pathname)) {
    return false;
  }

  let normalized = pathname;
  try {
    normalized = decodeURIComponent(pathname);
  } catch {
    return true;
  }
  const lower = normalized.toLowerCase();

  for (const prefix of BLOCKED_EXACT_PREFIXES) {
    if (lower === prefix || lower.startsWith(`${prefix}/`) || lower.startsWith(`${prefix}.`)) {
      return true;
    }
  }

  if (BLOCKED_EXTENSION_RE.test(lower)) {
    return true;
  }

  return false;
}

export function resolveMaxRequestBodyBytes(pathname: string, method: string): number | null {
  const upper = method.toUpperCase();
  if (upper === "GET" || upper === "HEAD" || upper === "OPTIONS") {
    return null;
  }
  if (pathname.startsWith("/api/vcaas/upload/")) {
    return MAX_UPLOAD_BODY_BYTES;
  }
  if (pathname.startsWith("/api/auth/") || pathname.startsWith("/api/admin/")) {
    return MAX_AUTH_ADMIN_BODY_BYTES;
  }
  if (pathname.startsWith("/api/vcaas/") || pathname.startsWith("/api/visual-edit/")) {
    return MAX_API_JSON_BODY_BYTES;
  }
  return null;
}

export function buildAppCsp(isProd: boolean): string {
  const frameSources = isProd
    ? "'self' https://*.totalum-project.com https://*.webapp-project.com https://*.vercel.app https://vercel.live"
    : "'self' https://*.totalum-project.com https://*.webapp-project.com https://*.vercel.app https://vercel.live http://localhost:* http://127.0.0.1:*";

  const directives = [
    "default-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    "frame-ancestors 'self'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://cdn.jsdelivr.net https://vercel.live blob:",
    "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data: https://cdn.jsdelivr.net",
    "connect-src 'self' https://api.vercel.com https://cdn.jsdelivr.net https://*.totalum-project.com https://*.webapp-project.com https://*.totalum.app",
    "worker-src 'self' blob:",
    `frame-src ${frameSources}`,
  ];

  if (isProd) {
    directives.push("upgrade-insecure-requests");
  }

  return directives.join("; ");
}

export function applySecurityHeaders(headers: Headers, pathname: string, isProd: boolean): void {
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), browsing-topics=()");
  headers.set("X-DNS-Prefetch-Control", "off");
  headers.set("X-Permitted-Cross-Domain-Policies", "none");
  headers.set("X-Frame-Options", "SAMEORIGIN");

  if (isProd) {
    headers.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
  }

  if (isPreviewFrameRoute(pathname)) {
    // Allow embedding the proxied preview inside the studio iframe while denying external framing.
    headers.set("Content-Security-Policy", "frame-ancestors 'self'");
    return;
  }

  headers.set("Cross-Origin-Opener-Policy", "same-origin");
  headers.set("Content-Security-Policy", buildAppCsp(isProd));
}
