import { NextResponse } from "next/server";
import { hydrateLocalProjectFromDb } from "@/lib/local-ai/pg-sync";
import { readProjectMeta, resolveLocalPreviewAsset } from "@/lib/local-ai/store";
import { injectAgent, injectErrorListener, rewriteCss, rewriteHtml } from "@/lib/preview-proxy";

function ensureBaseHref(html: string, base: string): string {
  if (/<base\b/i.test(html)) return html;
  const baseTag = `<base href="${base}/" />`;
  const headOpen = /<head[^>]*>/i.exec(html);
  if (headOpen) {
    const at = headOpen.index + headOpen[0].length;
    return html.slice(0, at) + baseTag + html.slice(at);
  }
  return `${baseTag}${html}`;
}

function buildPendingHtmlResponse(isBuilding: boolean, isLive: boolean): NextResponse {
  const title = isLive
    ? "Not published yet"
    : isBuilding
    ? "Building live preview…"
    : "No preview built yet";
  const subtitle = isLive
    ? "Click Publish in the workspace header to push your app to this live URL."
    : isBuilding
    ? "Your app is being generated and synced automatically. This view updates in moments."
    : "Send a prompt in the chat panel to generate or update this application.";

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  ${isBuilding ? '<meta http-equiv="refresh" content="3" />' : ""}
  <title>${title}</title>
  <style>
    body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:system-ui,-apple-system,sans-serif;background:#f8fafc;color:#0f172a;padding:24px;}
    .card{max-width:420px;text-align:center;background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:32px;box-shadow:0 6px 24px rgba(15,23,42,.06);}
    .dot{width:40px;height:40px;border-radius:999px;margin:0 auto 16px;border:3px solid #e2e8f0;border-top-color:#2563eb;${isBuilding ? "animation:spin 1s linear infinite;" : ""}}
    @keyframes spin{to{transform:rotate(360deg)}}
    h1{font-size:17px;margin:0 0 8px;font-weight:600;}
    p{font-size:13px;line-height:1.5;color:#475569;margin:0;}
  </style>
</head>
<body>
  <div class="card">
    <div class="dot"></div>
    <h1>${title}</h1>
    <p>${subtitle}</p>
  </div>
</body>
</html>`;

  return new NextResponse(html, {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}

export async function serveLocalPreviewResponse(params: {
  projectId: string;
  scope: "dev" | "live";
  pathSegments: string[];
  base: string;
  withVisualAgent?: boolean;
}): Promise<NextResponse> {
  await hydrateLocalProjectFromDb(params.projectId, params.scope);
  const asset = resolveLocalPreviewAsset(params.projectId, params.scope, params.pathSegments);
  if (!asset) {
    const cleanSegs = params.pathSegments.filter(Boolean);
    const isRootHtmlRequest = cleanSegs.length === 0 || (cleanSegs.length === 1 && cleanSegs[0] === "index.html");
    if (isRootHtmlRequest) {
      const meta = readProjectMeta(params.projectId);
      return buildPendingHtmlResponse(meta?.agentProcessStatus === "init", params.scope === "live");
    }
    return new NextResponse(params.scope === "live" ? "Site not published yet." : "Preview file not found.", {
      status: 404,
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
    });
  }

  if (asset.contentType.includes("text/html")) {
    let html = ensureBaseHref(rewriteHtml(asset.buffer.toString("utf8"), params.base), params.base);
    if (params.withVisualAgent) {
      html = injectAgent(html, params.base);
    }
    if (params.scope === "dev") {
      html = injectErrorListener(html);
    }
    return new NextResponse(html, {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
    });
  }

  if (asset.contentType.includes("text/css")) {
    const css = rewriteCss(asset.buffer.toString("utf8"), params.base);
    return new NextResponse(css, {
      status: 200,
      headers: { "content-type": asset.contentType, "cache-control": "no-store" },
    });
  }

  return new NextResponse(new Uint8Array(asset.buffer), {
    status: 200,
    headers: { "content-type": asset.contentType, "cache-control": "no-store" },
  });
}
