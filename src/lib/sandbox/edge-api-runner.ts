import { runProjectSql } from "./pglite-runtime";

export interface EdgeApiRequest {
  method: string;
  path: string;
  body?: unknown;
  headers?: Record<string, string>;
}

export interface EdgeApiResponse {
  status: number;
  body: unknown;
}

export async function executeEdgeApiRequest(
  projectId: string,
  req: EdgeApiRequest,
  handlers: Record<
    string,
    (ctx: {
      req: EdgeApiRequest;
      sql: (query: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;
    }) => Promise<EdgeApiResponse>
  >
): Promise<EdgeApiResponse> {
  const handler = handlers[req.path];
  if (!handler) {
    return { status: 404, body: { error: `Route not found: ${req.path}` } };
  }
  try {
    return await handler({
      req,
      sql: async (query, params) => {
        const res = await runProjectSql(projectId, query, params);
        return res.rows;
      },
    });
  } catch (err) {
    return {
      status: 500,
      body: { error: err instanceof Error ? err.message : String(err) },
    };
  }
}
