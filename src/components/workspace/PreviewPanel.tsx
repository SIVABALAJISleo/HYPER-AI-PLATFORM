"use client";

import { useEffect, useState } from "react";
import type { RefObject } from "react";
import { Monitor, Loader2, Archive } from "lucide-react";
import { BuildingLoader } from "@/components/workspace/BuildingLoader";
import type { PreviewRuntimeError } from "@/lib/preview-health";
import { PREVIEW_ERROR_MESSAGE } from "@/lib/preview-proxy";
import { compileProject, compileVirtualApp } from "@/lib/sandbox/esbuild-runtime";
import { PREVIEW_IFRAME_SANDBOX, type IframeBridgeEvent } from "@/lib/sandbox/iframe-bridge";

export { compileProject, compileVirtualApp, PREVIEW_IFRAME_SANDBOX };
export type { IframeBridgeEvent };

interface PreviewPanelProps {
  previewUrl: string | null;
  onRefresh: () => void;
  loading?: boolean;
  mobilePreview?: boolean;
  iframePath?: string;
  cached?: boolean;
  proxiedSrc?: string | null;
  frameRef?: RefObject<HTMLIFrameElement | null>;
  buildStage?: string | null;
  onRuntimeError?: (error: PreviewRuntimeError) => void;
  files?: Record<string, string>;
}

export function PreviewPanel({ previewUrl, onRefresh, loading, mobilePreview = false, iframePath = "/", cached = false, proxiedSrc, frameRef, buildStage, onRuntimeError, files }: PreviewPanelProps) {
  const [iframeLoading, setIframeLoading] = useState(true);
  const [compiledHtml, setCompiledHtml] = useState<string>("");
  const [compileError, setCompileError] = useState<{ text: string; file?: string; line?: number; column?: number } | null>(null);
  /** ⚠️ The proxy wins when present — see `proxiedSrc`. */
  const base = (proxiedSrc || previewUrl || "").replace(/\/$/, "");
  const fullIframeUrl = base ? `${base}${iframePath === "/" ? "" : iframePath}` : null;

  useEffect(() => {
    if (fullIframeUrl || !files || Object.keys(files).length === 0) return;
    let cancelled = false;
    compileProject(files).then((res) => {
      if (cancelled) return;
      if (res.error) {
        setCompileError(res.error);
        setCompiledHtml("");
      } else {
        setCompileError(null);
        setCompiledHtml(res.html);
      }
      setIframeLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [fullIframeUrl, files]);

  useEffect(() => {
    if (!onRuntimeError) return;
    let previewOrigin = "";
    try {
      if (previewUrl) {
        previewOrigin = new URL(previewUrl, window.location.origin).origin;
      }
    } catch {
      previewOrigin = "";
    }

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin && (!previewOrigin || event.origin !== previewOrigin)) {
        return;
      }
      const data = event.data as {
        type?: string;
        payload?: {
          kind?: "runtime" | "promise" | "overlay" | "log";
          message?: string;
          stack?: string;
          source?: string;
          line?: number;
          col?: number;
          route?: string;
        };
      } | null;
      if (!data || data.type !== PREVIEW_ERROR_MESSAGE || !data.payload?.message) return;

      onRuntimeError({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        message: data.payload.message,
        stack: data.payload.stack,
        source: data.payload.source,
        line: data.payload.line,
        col: data.payload.col,
        route: data.payload.route || iframePath,
        kind: data.payload.kind || "runtime",
        timestamp: new Date().toISOString(),
      });
    };

    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [onRuntimeError, previewUrl, iframePath]);

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* iframe - no URL bar here, it's in the header now */}
      <div className="relative flex flex-1 items-center justify-center overflow-hidden bg-surface-base">
        {/* Cached snapshot indicator: shown when the dev server is not active and
            we're displaying the cachedDevelopmentUrl static snapshot */}
        {previewUrl && cached && (
          <div className="absolute top-2 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-warning-subtle px-2.5 py-1 text-[11px] font-medium text-warning-subtle-foreground shadow-sm">
            <Archive className="w-3 h-3" />
            <span>Cached snapshot · server sleeping</span>
          </div>
        )}
        {compileError ? (
          <div className="m-4 max-w-xl rounded-xl border border-red-300 bg-red-50 p-4 text-xs text-red-900 shadow-sm">
            <p className="font-semibold text-red-700">Compilation Error</p>
            {(compileError.file || compileError.line) && (
              <p className="mt-1 font-mono text-[11px] text-red-600">
                {compileError.file || "unknown"}
                {compileError.line ? `:${compileError.line}` : ""}
              </p>
            )}
            <pre className="mt-2 whitespace-pre-wrap font-mono text-[11px]">{compileError.text}</pre>
          </div>
        ) : !previewUrl && !compiledHtml ? (
          loading ? <BuildingLoader stage={buildStage} /> : (
            <div className="flex flex-col items-center justify-center text-center px-8">
              <Monitor className="mb-4 size-10 text-ink-4" />
              <p className="mb-1 text-sm font-medium text-ink-2">No preview yet</p>
              <p className="text-xs text-ink-3">Send a prompt to start building</p>
            </div>
          )
        ) : (
          <div className={`bg-white transition-all duration-300 relative ${
            mobilePreview ? "w-[375px] h-[667px] rounded-[2.25rem] border-[8px] border-ink overflow-hidden shadow-floating" : "w-full h-full"
          }`}>
            {iframeLoading && (
              <div className="absolute inset-0 flex items-center justify-center bg-white z-10">
                <Loader2 className="size-6 animate-spin text-ink-4" />
              </div>
            )}
            <iframe
              /* ⚠️ REMOUNT WHEN THE ORIGIN CHANGES. Swapping the `src` between the direct
                 URL and the proxy without a new element leaves the old document (and its
                 injected agent, or lack of one) in place. */
              key={proxiedSrc ? "proxy" : fullIframeUrl ? "direct" : "srcdoc"}
              ref={frameRef}
              src={fullIframeUrl || undefined}
              srcDoc={!fullIframeUrl && compiledHtml ? compiledHtml : undefined}
              className="w-full h-full border-0"
              title="Preview"
              sandbox={!fullIframeUrl && compiledHtml ? "allow-scripts allow-forms allow-modals" : "allow-scripts allow-same-origin allow-forms allow-popups allow-modals"}
              onLoad={() => setIframeLoading(false)}
            />
          </div>
        )}
      </div>
    </div>
  );
}
