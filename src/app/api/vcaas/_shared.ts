import { and, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { getDb, isDatabaseConfigured } from "@/db";
import { userProjects } from "@/db/schema";
import { extractClientIp, recordAuditLog } from "@/lib/audit";
import { getAuth } from "@/lib/auth";
import { applyRateLimit, rateLimitExceededResponse, type RateLimitScope } from "@/lib/rate-limit";

export { isRoutableProjectSlug } from "@/lib/project-slug";

export interface VcaasContext {
  accountUserId: string;
}

export interface VcaasTeam {
  userId: string;
  role: string;
  email: string;
  ipAddress: string;
}

export interface VcaasAuthOk {
  ok: true;
  ctx: VcaasContext;
  team: VcaasTeam;
}

export type VcaasAuthResult = VcaasAuthOk | { ok: false; response: NextResponse };
export type VcaasAuthFailed = Extract<VcaasAuthResult, { ok: false }>;

export function authFailed(result: VcaasAuthResult): result is VcaasAuthFailed {
  return result.ok === false;
}

const COLLECTION_PROJECT_SEGMENTS = new Set(["launch", "credit-limits"]);
const ACCOUNT_WRITE_ROOTS = new Set(["domains", "webhooks", "project-groups"]);

/**
 * Resolves the authenticated, email-verified user via Better Auth and applies Upstash rate limiting.
 */
export async function resolveVcaasContext(
  req?: Request,
  options?: { rateScope?: RateLimitScope; skipRateLimit?: boolean; requireAdmin?: boolean }
): Promise<VcaasAuthResult> {
  if (!isDatabaseConfigured()) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "DATABASE_URL is not configured.", code: "UNKNOWN" },
        { status: 503 }
      ),
    };
  }

  const reqHeaders = req ? new Headers(req.headers) : await headers();
  const ipAddress = extractClientIp(reqHeaders);

  const session = await getAuth().api.getSession({ headers: reqHeaders }).catch(() => null);
  if (!session?.user) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "Authentication required.", code: "UNAUTHORIZED" },
        { status: 401 }
      ),
    };
  }

  const u = session.user as {
    id: string;
    email: string;
    emailVerified?: boolean;
    role?: string | null;
    banned?: boolean | null;
  };

  if (u.banned) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "Your account has been suspended.", code: "FORBIDDEN" },
        { status: 403 }
      ),
    };
  }

  if (!u.emailVerified) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "Please verify your email address to use the builder.", code: "EMAIL_NOT_VERIFIED" },
        { status: 403 }
      ),
    };
  }

  const role = u.role || "user";
  if (options?.requireAdmin && role !== "admin") {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "Admin access required.", code: "FORBIDDEN" },
        { status: 403 }
      ),
    };
  }

  if (!options?.skipRateLimit) {
    const method = (req?.method || "GET").toUpperCase();
    const scope = options?.rateScope || (method === "GET" || method === "HEAD" ? "vcaas-read" : "vcaas-write");
    const rl = await applyRateLimit(scope, `${u.id}:${ipAddress}`);
    if (!rl.allowed) {
      return { ok: false, response: rateLimitExceededResponse(rl) };
    }
  }

  return {
    ok: true,
    ctx: { accountUserId: u.id },
    team: { userId: u.id, role, email: u.email, ipAddress },
  };
}

/**
 * Enforces per-user project ownership on `/projects/:projectId/*` routes and guards
 * operator account-wide mutations behind admin role.
 */
export async function enforceProjectScope(
  team: VcaasTeam,
  method: string,
  path: string[]
): Promise<NextResponse | null> {
  const root = path[0];
  if (!root) return null;

  if (root !== "projects") {
    if (ACCOUNT_WRITE_ROOTS.has(root) && method.toUpperCase() !== "GET" && team.role !== "admin") {
      return NextResponse.json(
        { ok: false, error: "Only administrators can modify account-level resources.", code: "FORBIDDEN" },
        { status: 403 }
      );
    }
    return null;
  }

  const second = path[1];
  if (!second || COLLECTION_PROJECT_SEGMENTS.has(second)) {
    return null;
  }

  const projectId = decodeURIComponent(second);
  const [owned] = await getDb()
    .select({ id: userProjects.id })
    .from(userProjects)
    .where(and(eq(userProjects.userId, team.userId), eq(userProjects.vcaasProjectId, projectId)))
    .limit(1);

  if (!owned) {
    return NextResponse.json(
      { ok: false, error: "Project not found or access denied.", code: "PROJECT_NOT_FOUND" },
      { status: 403 }
    );
  }

  return null;
}

export async function listOwnedProjectIds(userId: string): Promise<Set<string>> {
  const rows = await getDb()
    .select({ vcaasProjectId: userProjects.vcaasProjectId })
    .from(userProjects)
    .where(eq(userProjects.userId, userId));
  return new Set(rows.map((r) => r.vcaasProjectId));
}

export async function recordOwnedProject(
  userId: string,
  vcaasProjectId: string,
  ipAddress?: string | null,
  action = "project.create"
): Promise<void> {
  await getDb()
    .insert(userProjects)
    .values({ userId, vcaasProjectId })
    .onConflictDoNothing();

  await recordAuditLog({
    actorUserId: userId,
    targetUserId: userId,
    action,
    resourceType: "vcaas_project",
    resourceId: vcaasProjectId,
    ipAddress: ipAddress ?? null,
  });
}

export async function deleteOwnedProject(
  userId: string,
  vcaasProjectId: string,
  ipAddress?: string | null
): Promise<void> {
  await getDb()
    .delete(userProjects)
    .where(and(eq(userProjects.userId, userId), eq(userProjects.vcaasProjectId, vcaasProjectId)));

  await recordAuditLog({
    actorUserId: userId,
    targetUserId: userId,
    action: "project.delete",
    resourceType: "vcaas_project",
    resourceId: vcaasProjectId,
    ipAddress: ipAddress ?? null,
  });
}
