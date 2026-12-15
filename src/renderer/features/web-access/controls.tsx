import { Fragment } from "react";
import { Copy, ExternalLink } from "lucide-react";
import type { I18n } from "@asterism-app/sdk/renderer";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemSeparator } from "@asterism-app/ui/ui/item";
import { StatusText, type StatusTone } from "@asterism-app/ui/ui/status";
import { cn } from "@asterism-app/ui/utils";
import { isLoopbackHost, type WebServerEndpoint, type WebServerState, type WebServerStatus } from "@asterism-app/runtime/shared/web-server";
import { webAccessMessages as messages } from "../../messages/web-access";
import { useI18n } from "../../shared/i18n";
import { toast } from "../../shared/toast";

export const webAccessStatusTone: Record<WebServerStatus, StatusTone> = {
  running: "success",
  starting: "progress",
  error: "error",
  stopped: "neutral",
};

export const webAccessStatusLabel = {
  running: messages.statusRunning,
  starting: messages.statusStarting,
  error: messages.statusError,
  stopped: messages.statusOff,
} as const;

export async function copyWebAccessUrl(url: string, i18n: Pick<I18n, "text">): Promise<void> {
  try {
    await navigator.clipboard.writeText(url);
    toast.success(i18n.text(messages.urlCopied));
  } catch {
    toast.error(i18n.text(messages.urlCopyFailed));
  }
}

export function formatEndpointScope(endpoint: WebServerEndpoint, i18n: Pick<I18n, "text">): string {
  if (endpoint.scope === "loopback") return i18n.text(messages.scopeLoopback);
  const label = i18n.text(messages.scopeNetwork);
  return endpoint.interfaceName ? `${label} · ${endpoint.interfaceName}` : label;
}

export function formatWebAccessSummary(state: WebServerState, i18n: Pick<I18n, "text" | "formatMessage">) {
  const statusLabel = i18n.text(webAccessStatusLabel[state.status]);
  const label = i18n.formatMessage(messages.indicatorLabel, { status: statusLabel });
  const primaryUrl = state.endpoints[0]?.url;
  const parts = [label];
  if (state.status === "running") {
    if (state.clientCount > 0) parts.push(i18n.formatMessage(messages.connectionsShort, { count: state.clientCount }));
    if (primaryUrl) parts.push(primaryUrl);
  }
  return { statusLabel, label, tooltip: parts.join(" · ") };
}

/** Shared list of active listening URLs used by both the Web access settings page and the titlebar popover. */
export function WebAccessEndpointList({ endpoints, compact = false, className }: {
  endpoints: readonly WebServerEndpoint[]; compact?: boolean; className?: string;
}) {
  const i18n = useI18n();
  if (!endpoints.length) return null;
  return <ItemGroup className={cn("surface-group", compact && "max-h-52 overflow-y-auto", className)}>
    {endpoints.map((endpoint, index) => <Fragment key={endpoint.url}>
      {index > 0 && <ItemSeparator />}
      <Item size="sm" className={cn(compact && "px-3 py-2")}>
        <ItemContent className="min-w-0 gap-0.5">
          <code className="type-code block truncate text-xs text-foreground select-all" translate="no">{endpoint.url}</code>
          <ItemDescription className="truncate text-xs">{formatEndpointScope(endpoint, i18n)}</ItemDescription>
        </ItemContent>
        <ItemActions className="shrink-0 gap-1">
          {endpoint.scope === "loopback" && (
            <IconButton size="icon-xs" label={i18n.text(messages.openUrl)} asChild>
              <a href={endpoint.url} target="_blank" rel="noopener noreferrer"><ExternalLink /></a>
            </IconButton>
          )}
          <IconButton size="icon-xs" label={i18n.text(messages.copyUrl)} onClick={() => { void copyWebAccessUrl(endpoint.url, i18n); }}>
            <Copy />
          </IconButton>
        </ItemActions>
      </Item>
    </Fragment>)}
  </ItemGroup>;
}

/** Shown only when the configured bind address reaches beyond loopback while password protection is not enabled. */
export function WebAccessNetworkWarning({ host, passwordSet = false, className }: {
  host: string; passwordSet?: boolean; className?: string;
}) {
  const i18n = useI18n();
  if (!host || passwordSet || isLoopbackHost(host)) return null;
  return <StatusText tone="warning" className={className}>{i18n.text(messages.unauthenticatedWarning)}</StatusText>;
}
