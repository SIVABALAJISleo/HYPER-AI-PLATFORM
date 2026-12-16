// Security, CORS, CSP, and auth boundary enforced across pages and API routes.
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { isDatabaseConfigured } from "@/db";
import { getAuth } from "@/lib/auth";
import {
  applySecurityHeaders,
  isBlockedProbePath,
  isBotIdProxyPath,
  resolveMaxRequestBodyBytes,
} from "@/lib/security-headers";

const PUBLIC_PAGE_PREFIXES = ["/login", "/signup", "/verify-email", "/pricing", "/changelog", "/showcase", "/docs", "/contact", "/terms", "/privacy", "/refund", "/status", "/enterprise", "/community", "/blog"];
const DISALLOWED_METHODS = new Set(["TRACE", "TRACK", "CONNECT"]);

function isPublicPath(pathname: string): boolean {
  if (pathname === "/robots.txt") return true;
  if (
    pathname === "/api/config" ||
    pathname === "/api/health" ||
    pathname === "/api/billing/webhook" ||
    pathname === "/api/billing/rollover" ||
    pathname === "/api/enterprise/sso/initiate" ||
    pathname.startsWith("/api/scim/")
  ) {
    return true;
  }
  if (pathname === "/api/auth" || pathname.startsWith("/api/auth/")) return true;
  if (isBotIdProxyPath(pathname)) return true;
  return PUBLIC_PAGE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

function finalizeResponse(response: NextResponse, request: NextRequest): NextResponse {
  addCorsHeaders(response, request);
  applySecurityHeaders(response.headers, request.nextUrl.pathname, isProduction);
  return response;
}

function safeOrigin(rawUrl: string): string {
  if (!rawUrl) return "";
  try {
    return new URL(rawUrl).origin;
  } catch {
    return "";
  }
}

const isProduction = process.env.NODE_ENV === "production";
const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "").trim();
// Extract origin from app URL (e.g. "https://my-app.com" from "https://my-app.com/")
const appOrigin = safeOrigin(appUrl);
const vercelProdOrigin = safeOrigin(
  process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL.trim()}`
    : ""
);

/**
 * Check if an origin is allowed for CORS
 * - Development: any origin
 * - Production: NEXT_PUBLIC_APP_URL, *.totalum-project.com, or same-host (custom domains)
 */
function isAllowedOrigin(origin: string, request: NextRequest): boolean {
  if (!isProduction) return true;
  if (appOrigin && origin === appOrigin) return true;
  if (vercelProdOrigin && origin === vercelProdOrigin) return true;
  if (/^https:\/\/[^/]+\.totalum-project\.com$/.test(origin)) return true;

  // Trust same-host requests — custom domains served by this same server
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host");
  if (host && origin === `https://${host}`) return true;

  return false;
}

// Add CORS headers if the origin is allowed
function addCorsHeaders(response: NextResponse, request: NextRequest) {
  const origin = request.headers.get("origin");

  if (origin && isAllowedOrigin(origin, request)) {
    response.headers.set("Access-Control-Allow-Origin", origin);
    response.headers.set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, PATCH, OPTIONS");
    response.headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Requested-With");
    response.headers.set("Access-Control-Allow-Credentials", "true");
    response.headers.set("Access-Control-Max-Age", "86400");
    response.headers.set("Vary", "Origin");
  }

  return response;
}

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (DISALLOWED_METHODS.has(request.method.toUpperCase())) {
    return finalizeResponse(new NextResponse(null, { status: 405 }), request);
  }

  if (isBlockedProbePath(pathname)) {
    return finalizeResponse(
      new NextResponse(null, {
        status: 404,
        headers: { "Cache-Control": "public, max-age=300" },
      }),
      request
    );
  }

  const maxBodyBytes = resolveMaxRequestBodyBytes(pathname, request.method);
  if (maxBodyBytes !== null) {
    const contentLength = Number(request.headers.get("content-length") || "0");
    if (Number.isFinite(contentLength) && contentLength > maxBodyBytes) {
      return finalizeResponse(
        NextResponse.json(
          {
            ok: false,
            error: "Request body exceeds maximum allowed size.",
            code: "PAYLOAD_TOO_LARGE",
          },
          { status: 413 }
        ),
        request
      );
    }
  }

  // Handle CORS preflight requests
  if (request.method === "OPTIONS") {
    const response = new NextResponse(null, { status: 204 });
    return finalizeResponse(response, request);
  }

  if (isPublicPath(pathname)) {
    return finalizeResponse(NextResponse.next(), request);
  }

  let sessionUser: {
    id?: string;
    email?: string;
    emailVerified?: boolean;
    role?: string | null;
    banned?: boolean | null;
  } | null = null;

  if (isDatabaseConfigured()) {
    try {
      const session = await getAuth().api.getSession({ headers: request.headers });
      sessionUser = (session?.user as typeof sessionUser) ?? null;
    } catch {
      sessionUser = null;
    }
  }

  const isApi = pathname.startsWith("/api/");

  if (!sessionUser?.id) {
    if (isApi) {
      return finalizeResponse(
        NextResponse.json(
          { ok: false, error: "Authentication required. Please sign in.", code: "UNAUTHORIZED" },
          { status: 401 }
        ),
        request
      );
    }
    const loginUrl = new URL("/login", request.url);
    if (pathname !== "/") {
      loginUrl.searchParams.set("redirect", `${pathname}${search}`);
    }
    return finalizeResponse(NextResponse.redirect(loginUrl), request);
  }

  if (sessionUser.banned) {
    if (isApi) {
      return finalizeResponse(
        NextResponse.json(
          { ok: false, error: "Account is suspended.", code: "FORBIDDEN" },
          { status: 403 }
        ),
        request
      );
    }
    return finalizeResponse(NextResponse.redirect(new URL("/login?error=suspended", request.url)), request);
  }

  if (!sessionUser.emailVerified) {
    if (isApi) {
      return finalizeResponse(
        NextResponse.json(
          {
            ok: false,
            error: "Email verification required. Check your inbox for the verification link.",
            code: "EMAIL_NOT_VERIFIED",
          },
          { status: 403 }
        ),
        request
      );
    }
    return finalizeResponse(NextResponse.redirect(new URL("/verify-email", request.url)), request);
  }

  const isAdminRoute =
    pathname === "/admin" ||
    pathname.startsWith("/admin/") ||
    pathname === "/api/admin" ||
    pathname.startsWith("/api/admin/");

  if (isAdminRoute && (sessionUser.role || "user") !== "admin") {
    if (isApi) {
      return finalizeResponse(
        NextResponse.json(
          { ok: false, error: "Administrator role required.", code: "FORBIDDEN" },
          { status: 403 }
        ),
        request
      );
    }
    return finalizeResponse(NextResponse.redirect(new URL("/", request.url)), request);
  }

  return finalizeResponse(NextResponse.next(), request);
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - public folder
     */
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
