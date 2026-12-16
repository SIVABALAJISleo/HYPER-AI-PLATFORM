import { NextResponse } from "next/server";
import { McpClientRegistry } from "@/lib/mcp/client-registry";

const registry = new McpClientRegistry();

export async function GET() {
  return NextResponse.json({
    ok: true,
    servers: registry.listServers(),
    tools: registry.discoverTools(),
  });
}
