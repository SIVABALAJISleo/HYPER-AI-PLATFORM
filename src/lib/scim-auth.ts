import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { getDb, isDatabaseConfigured } from "@/db";
import { ensureEnterpriseSchema } from "@/db/ensure-enterprise";
import { workspaces } from "@/db/schema";

export async function authenticateScimRequest(req: NextRequest): Promise<
  | { ok: true; workspaceId: string; ownerUserId: string }
  | { ok: false; response: NextResponse }
> {
  if (!isDatabaseConfigured()) {
    return { ok: false, response: NextResponse.json({ detail: "Database not configured" }, { status: 503 }) };
  }
  await ensureEnterpriseSchema();

  const authHeader = req.headers.get("authorization") || "";
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  const rawToken = match?.[1]?.trim() || "";
  if (!rawToken) {
    return {
      ok: false,
      response: NextResponse.json(
        { schemas: ["urn:ietf:params:scim:api:messages:2.0:Error"], detail: "Missing Bearer token", status: "401" },
        { status: 401 }
      ),
    };
  }

  const hash = crypto.createHash("sha256").update(rawToken).digest("hex");
  const [ws] = await getDb()
    .select({ id: workspaces.id, ownerUserId: workspaces.ownerUserId })
    .from(workspaces)
    .where(and(eq(workspaces.scimEnabled, true), eq(workspaces.scimTokenHash, hash)))
    .limit(1);

  if (!ws) {
    return {
      ok: false,
      response: NextResponse.json(
        { schemas: ["urn:ietf:params:scim:api:messages:2.0:Error"], detail: "Invalid or revoked SCIM token", status: "401" },
        { status: 401 }
      ),
    };
  }

  return { ok: true, workspaceId: ws.id, ownerUserId: ws.ownerUserId };
}

export function inferRoleFromGroupName(name: string, explicitRole?: string | null): "admin" | "editor" | "viewer" {
  if (explicitRole === "admin" || explicitRole === "editor" || explicitRole === "viewer") {
    return explicitRole;
  }
  const low = name.toLowerCase();
  if (low.includes("admin") || low.includes("owner") || low.includes("security")) return "admin";
  if (low.includes("viewer") || low.includes("read") || low.includes("audit")) return "viewer";
  return "editor";
}
