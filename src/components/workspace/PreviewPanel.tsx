"use client";

import { useEffect, useState } from "react";
import type { RefObject } from "react";
import { Monitor, Loader2, Archive } from "lucide-react";
import { BuildingLoader } from "@/components/workspace/BuildingLoader";
import type { PreviewRuntimeError } from "@/lib/preview-health";
import { PREVIEW_ERROR_MESSAGE } from "@/lib/preview-proxy";
import { compileVirtualApp } from "@/lib/sandbox/esbuild-runtime";
import { PREVIEW_IFRAME_SANDBOX, type IframeBridgeEvent } from "@/lib/sandbox/iframe-bridge";

export { compileVirtualApp, PREVIEW_IFRAME_SANDBOX };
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
}

export function PreviewPanel({ previewUrl, onRefresh, loading, mobilePreview = false, iframePath = "/", cached = false, proxiedSrc, frameRef, buildStage, onRuntimeError }: PreviewPanelProps) {
  const [iframeLoading, setIframeLoading] = useState(true);
  /** ⚠️ The proxy wins when present — see `proxiedSrc`. */
  const base = (proxiedSrc || previewUrl || "").replace(/\/$/, "");
  const fullIframeUrl = base ? `${base}${iframePath === "/" ? "" : iframePath}` : null;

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
        {!previewUrl ? (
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
              key={proxiedSrc ? "proxy" : "direct"}
              ref={frameRef}
              src={fullIframeUrl || undefined}
              className="w-full h-full border-0"
              title="Preview"
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals"
              onLoad={() => setIframeLoading(false)}
            />
          </div>
        )}
      </div>
    </div>
  );
}
