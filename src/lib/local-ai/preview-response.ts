import { NextResponse } from "next/server";
import { hydrateLocalProjectFromDb } from "@/lib/local-ai/pg-sync";
import { resolveLocalPreviewAsset } from "@/lib/local-ai/store";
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
