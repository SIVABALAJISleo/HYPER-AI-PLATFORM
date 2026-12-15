import { and, eq, inArray, or } from "drizzle-orm";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { getDb, isDatabaseConfigured } from "@/db";
import { ensureEnterpriseSchema } from "@/db/ensure-enterprise";
import { userProjects, workspaceMembers } from "@/db/schema";
import { extractClientIp, recordAuditLog } from "@/lib/audit";
import { getAuth } from "@/lib/auth";
import { applyRateLimit, rateLimitExceededResponse, type RateLimitScope } from "@/lib/rate-limit";
import {
  canEditRole,
  ensurePersonalWorkspace,
  getActiveWorkspaceId,
  getProjectAccess,
} from "@/lib/workspaces";

export { isRoutableProjectSlug } from "@/lib/project-slug";

export interface VcaasContext {
  accountUserId: string;
}

export interface VcaasTeam {
  userId: string;
  role: string;
  email: string;
  name: string;
  ipAddress: string;
  activeWorkspaceId?: string | null;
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

  await ensureEnterpriseSchema();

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
    name?: string | null;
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

  const personalWsId = await ensurePersonalWorkspace(u.id, u.name, u.email);
  const activeWorkspaceId = await getActiveWorkspaceId(u.id, reqHeaders, personalWsId);

  return {
    ok: true,
    ctx: { accountUserId: u.id },
    team: {
      userId: u.id,
      role,
      email: u.email,
      name: u.name || u.email.split("@")[0] || "Builder",
      ipAddress,
      activeWorkspaceId,
    },
  };
}

/**
 * Enforces workspace membership + role permissions on `/projects/:projectId/*` routes
 * and guards operator account-wide mutations behind admin role.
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
  const access = await getProjectAccess(team.userId, projectId);

  if (!access.allowed) {
    return NextResponse.json(
      { ok: false, error: "Project not found or access denied.", code: "PROJECT_NOT_FOUND" },
      { status: 403 }
    );
  }

  const upperMethod = method.toUpperCase();
  const isMutation = upperMethod !== "GET" && upperMethod !== "HEAD";
  if (isMutation && !canEditRole(access.role)) {
    return NextResponse.json(
      {
        ok: false,
        error: "Viewer role is read-only. Ask a workspace admin for Editor access to run builds or modify this project.",
        code: "FORBIDDEN",
      },
      { status: 403 }
    );
  }

  return null;
}

export async function listOwnedProjectIds(userId: string, activeWorkspaceId?: string | null): Promise<Set<string>> {
  const db = getDb();
  if (activeWorkspaceId) {
    const [member] = await db
      .select({ workspaceId: workspaceMembers.workspaceId })
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.workspaceId, activeWorkspaceId), eq(workspaceMembers.userId, userId)))
      .limit(1);

    if (member) {
      const wsRows = await db
        .select({ vcaasProjectId: userProjects.vcaasProjectId })
        .from(userProjects)
        .where(eq(userProjects.workspaceId, activeWorkspaceId));
      return new Set(wsRows.map((r) => r.vcaasProjectId));
    }
  }

  const memberships = await db
    .select({ workspaceId: workspaceMembers.workspaceId })
    .from(workspaceMembers)
    .where(eq(workspaceMembers.userId, userId));
  const wsIds = memberships.map((m) => m.workspaceId);

  const rows =
    wsIds.length > 0
      ? await db
          .select({ vcaasProjectId: userProjects.vcaasProjectId })
          .from(userProjects)
          .where(or(eq(userProjects.userId, userId), inArray(userProjects.workspaceId, wsIds)))
      : await db
          .select({ vcaasProjectId: userProjects.vcaasProjectId })
          .from(userProjects)
          .where(eq(userProjects.userId, userId));

  return new Set(rows.map((r) => r.vcaasProjectId));
}

export async function recordOwnedProject(
  userId: string,
  vcaasProjectId: string,
  ipAddress?: string | null,
  action = "project.create",
  options?: { workspaceId?: string | null; title?: string; description?: string; category?: string }
): Promise<void> {
  const workspaceId = options?.workspaceId || (await ensurePersonalWorkspace(userId));
  await getDb()
    .insert(userProjects)
    .values({
      userId,
      vcaasProjectId,
      workspaceId: workspaceId || null,
      title: options?.title ?? null,
      description: options?.description ?? null,
      category: options?.category ?? null,
    })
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
    .where(eq(userProjects.vcaasProjectId, vcaasProjectId));

  await recordAuditLog({
    actorUserId: userId,
    targetUserId: userId,
    action: "project.delete",
    resourceType: "vcaas_project",
    resourceId: vcaasProjectId,
    ipAddress: ipAddress ?? null,
  });
}
