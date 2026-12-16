export type McpPermissionPolicy = "allow" | "ask-before-run" | "deny";

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface McpServerRegistration {
  id: string;
  name: string;
  transport: "builtin" | "streamable-http";
  url?: string;
  policy: McpPermissionPolicy;
  tools: McpToolDefinition[];
}

export class McpClientRegistry {
  private servers = new Map<string, McpServerRegistration>();
  private handlers = new Map<string, (args: Record<string, unknown>) => Promise<unknown>>();

  constructor() {
    this.registerBuiltinDefaults();
  }

  private registerBuiltinDefaults(): void {
    this.registerServer(
      {
        id: "hyper-builtin-vfs",
        name: "Virtual Filesystem",
        transport: "builtin",
        policy: "allow",
        tools: [
          {
            name: "vfs_ping",
            description: "Health check for the built-in Virtual Filesystem MCP adapter",
            inputSchema: { type: "object", properties: {} },
          },
        ],
      },
      {
        vfs_ping: async () => ({ ok: true, adapter: "hyper-builtin-vfs", timestamp: new Date().toISOString() }),
      }
    );
  }

  registerServer(
    server: McpServerRegistration,
    toolHandlers: Record<string, (args: Record<string, unknown>) => Promise<unknown>> = {}
  ): void {
    this.servers.set(server.id, server);
    for (const [toolName, fn] of Object.entries(toolHandlers)) {
      this.handlers.set(`${server.id}:${toolName}`, fn);
    }
  }

  listServers(): McpServerRegistration[] {
    return Array.from(this.servers.values());
  }

  discoverTools(serverId?: string): McpToolDefinition[] {
    if (serverId) {
      return this.servers.get(serverId)?.tools || [];
    }
    return Array.from(this.servers.values()).flatMap((s) => s.tools);
  }

  async callTool(
    serverId: string,
    toolName: string,
    args: Record<string, unknown> = {}
  ): Promise<{ ok: boolean; result?: unknown; error?: string }> {
    const server = this.servers.get(serverId);
    if (!server) {
      return { ok: false, error: `MCP server "${serverId}" not found` };
    }
    if (server.policy === "deny") {
      return { ok: false, error: `MCP server "${serverId}" is denied by policy` };
    }
    const handler = this.handlers.get(`${serverId}:${toolName}`);
    if (!handler) {
      return { ok: false, error: `Tool "${toolName}" not found on "${serverId}"` };
    }
    try {
      const result = await handler(args);
      return { ok: true, result };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
}
