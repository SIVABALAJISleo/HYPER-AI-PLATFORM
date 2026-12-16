"use client";

import * as React from "react";
import { CpuIcon, ChevronDownIcon, KeyRoundIcon } from "lucide-react";
import { api } from "@/lib/api";
import type { AppConfigPayload, LocalAiProviderId } from "@/lib/ai-provider-types";
import {
  clearClientByokConfig,
  getClientByokConfig,
  saveClientByokConfig,
  type ByokProviderId,
} from "@/lib/local-ai/providers";

export { clearClientByokConfig, getClientByokConfig, saveClientByokConfig };
export type { ByokProviderId };
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

let cachedConfig: AppConfigPayload | null = null;
let inflightConfig: Promise<AppConfigPayload | null> | null = null;
const configListeners = new Set<(next: AppConfigPayload) => void>();

export function publishAppConfig(next: AppConfigPayload): void {
  cachedConfig = next;
  for (const listener of configListeners) {
    listener(next);
  }
}

export function useAppConfig(): AppConfigPayload | null {
  const [config, setConfig] = React.useState<AppConfigPayload | null>(cachedConfig);

  React.useEffect(() => {
    let active = true;
    const onUpdate = (next: AppConfigPayload) => {
      if (active) setConfig(next);
    };
    configListeners.add(onUpdate);

    if (cachedConfig) {
      setConfig(cachedConfig);
    } else {
      if (!inflightConfig) {
        inflightConfig = api.get<AppConfigPayload>("/api/config").then((res) => {
          if (res.ok && res.data) {
            publishAppConfig(res.data);
            return res.data;
          }
          return null;
        }).finally(() => {
          inflightConfig = null;
        });
      }
      void inflightConfig.then((data) => {
        if (active && data) setConfig(data);
      });
    }

    return () => {
      active = false;
      configListeners.delete(onUpdate);
    };
  }, []);

  return config;
}

export interface ProviderSelectorProps {
  config: AppConfigPayload | null;
  provider?: LocalAiProviderId;
  model?: string;
  onChange: (provider: LocalAiProviderId, model: string) => void;
  disabled?: boolean;
  className?: string;
}

export function ProviderSelector({
  config,
  provider,
  model,
  onChange,
  disabled,
  className,
}: ProviderSelectorProps) {
  if (!config || config.engine === "totalum") return null;

  const localProviders = config.providers.filter(
    (p): p is typeof p & { id: LocalAiProviderId } =>
      p.id === "gemini" || p.id === "openai" || p.id === "anthropic" || p.id === "demo"
  );
  const configuredCloud = localProviders.filter((p) => p.id !== "demo" && p.configured);
  const activeId: LocalAiProviderId =
    provider && localProviders.some((p) => p.id === provider)
      ? provider
      : config.activeProvider === "gemini" || config.activeProvider === "openai" || config.activeProvider === "anthropic"
        ? config.activeProvider
        : "demo";

  const activeInfo = localProviders.find((p) => p.id === activeId) || localProviders[0];
  const activeModel = model && activeInfo?.models.includes(model) ? model : activeInfo?.defaultModel || "offline-demo";
  const selectedKey = `${activeId}:${activeModel}`;

  const handleSelect = (composite: string) => {
    const colon = composite.indexOf(":");
    if (colon <= 0) return;
    const nextProvider = composite.slice(0, colon) as LocalAiProviderId;
    const nextModel = composite.slice(colon + 1);
    onChange(nextProvider, nextModel);
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          title="Select AI provider and model"
          className={cn(
            "bb-hairline inline-flex h-8 max-w-[190px] items-center gap-1.5 rounded-full bg-surface-2 px-2.5 text-xs font-medium text-ink-2 transition-colors hover:bg-muted disabled:opacity-50",
            className
          )}
        >
          <span
            className={cn(
              "size-1.5 shrink-0 rounded-full",
              activeId !== "demo" && configuredCloud.length > 0 ? "bg-emerald-500" : "bg-amber-500"
            )}
          />
          <CpuIcon className="size-3.5 shrink-0 text-ink-3" aria-hidden />
          <span className="truncate">
            {activeId === "demo" ? "Demo Builder" : activeModel}
          </span>
          <ChevronDownIcon className="size-3 shrink-0 text-ink-4" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        <DropdownMenuLabel className="text-xs font-medium text-ink-3">
          AI Provider &amp; Model
        </DropdownMenuLabel>
        <DropdownMenuRadioGroup value={selectedKey} onValueChange={handleSelect}>
          {localProviders.map((p, index) => (
            <React.Fragment key={p.id}>
              {index > 0 && <DropdownMenuSeparator />}
              <div className="flex items-center justify-between px-2 py-1 text-xs font-semibold text-ink-2">
                <span>{p.label}</span>
                <span className={cn("text-[10px] font-normal", p.configured ? "text-emerald-600" : "text-ink-4")}>
                  {p.id === "demo" ? "No key needed" : p.configured ? "Ready" : `Set ${p.envVar}`}
                </span>
              </div>
              {p.models.map((m) => (
                <DropdownMenuRadioItem
                  key={`${p.id}:${m}`}
                  value={`${p.id}:${m}`}
                  disabled={!p.configured}
                  className="text-xs"
                >
                  <span className="font-mono">{m}</span>
                </DropdownMenuRadioItem>
              ))}
            </React.Fragment>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
