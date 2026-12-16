import { NextRequest, NextResponse } from "next/server";
import { McpClientRegistry } from "@/lib/mcp/client-registry";

const registry = new McpClientRegistry();

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as {
    serverId?: string;
    toolName?: string;
    args?: Record<string, unknown>;
  };
  if (!body.serverId || !body.toolName) {
    return NextResponse.json(
      { ok: false, error: "serverId and toolName are required" },
      { status: 400 }
    );
  }
  const result = await registry.callTool(body.serverId, body.toolName, body.args || {});
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
