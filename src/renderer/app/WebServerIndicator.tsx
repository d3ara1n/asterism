import { useEffect, useId, useRef, useState } from "react";
import { Copy, ExternalLink, Radio, Square } from "lucide-react";
import { Button } from "@asterism-app/ui/ui/button";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { Popover, PopoverContent, PopoverTrigger } from "@asterism-app/ui/ui/popover";
import { StatusBadge, StatusIcon } from "@asterism-app/ui/ui/status";
import { Tooltip, TooltipContent, TooltipTrigger } from "@asterism-app/ui/ui/tooltip";
import { cn } from "@asterism-app/ui/utils";
import type { WebServerState } from "../../shared/web-server";
import { networkMessages as messages } from "../messages/network";
import { useI18n } from "../shared/i18n";
import { toast } from "../shared/toast";
import { host, hostCapabilities } from "../host";
import { webServerStatusLabel, webServerStatusTone } from "../features/settings/NetworkSettings";

/** Persistent titlebar indicator whenever the optional desktop Web server is active or failed to start. */
export function WebServerIndicator({ onSettings }: { onSettings: () => void }) {
  if (!hostCapabilities.webServer) return null;
  return <WebServerIndicatorContent onSettings={onSettings} />;
}

function WebServerIndicatorContent({ onSettings }: { onSettings: () => void }) {
  const i18n = useI18n();
  const [state, setState] = useState<WebServerState | null>(null);
  const [open, setOpen] = useState(false);
  const [stopping, setStopping] = useState(false);
  const navigating = useRef(false);
  const titleId = useId();

  useEffect(() => {
    let active = true;
    const accept = (value: WebServerState) => { if (active) setState(value); };
    const stop = host.webServer.onChanged(accept);
    void host.webServer.get().then(accept, () => {});
    return () => { active = false; stop(); };
  }, []);

  if (!state) return null;
  if (!open && state.status === "stopped") return null;

  const tone = webServerStatusTone[state.status];
  const label = i18n.text(webServerStatusLabel[state.status]);
  const summary = i18n.formatMessage(messages.webServerIndicator, { status: label });

  const copyUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success(i18n.text(messages.webServerUrlCopied));
    } catch {
      toast.error(i18n.text(messages.webServerUrlCopyFailed));
    }
  };

  const stopServer = async () => {
    setStopping(true);
    try {
      const next = await host.webServer.set({ ...state.preference, enabled: false });
      setState(next);
      setOpen(false);
    } catch {
      toast.error(i18n.text(messages.webServerSaveFailed));
    } finally {
      setStopping(false);
    }
  };

  return <Popover open={open} onOpenChange={setOpen}>
    <Tooltip>
      <TooltipTrigger asChild>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="xs" aria-label={summary}
            className={cn(
              "h-6 shrink-0 gap-1.5 rounded-full px-2 text-xs font-medium",
              state.status === "running" && "bg-success/12 text-success hover:bg-success/20 hover:text-success",
              state.status === "error" && "bg-destructive/12 text-destructive hover:bg-destructive/20 hover:text-destructive",
            )}>
            <StatusIcon tone={tone} icon={state.status === "running" ? Radio : undefined} className="size-3.5 shrink-0" />
            <span>{i18n.text(messages.webServerLiveLabel)}</span>
          </Button>
        </PopoverTrigger>
      </TooltipTrigger>
      <TooltipContent>{state.status === "running" && state.urls[0] ? `${summary} · ${state.urls[0]}` : summary}</TooltipContent>
    </Tooltip>
    <PopoverContent side="bottom" align="start" className="w-80 space-y-3" aria-labelledby={titleId}
      onCloseAutoFocus={event => {
        if (navigating.current) {
          event.preventDefault();
          navigating.current = false;
        }
      }}>
      <div className="flex items-center justify-between gap-2">
        <h2 id={titleId} className="type-label flex items-center gap-1.5">
          <StatusIcon tone={tone} icon={state.status === "running" ? Radio : undefined} className="size-4 shrink-0" />
          {i18n.text(messages.webServer)}
        </h2>
        <StatusBadge tone={tone}>{label}</StatusBadge>
      </div>
      {state.status === "error" && state.error && (
        <p className="type-caption text-destructive select-text wrap-anywhere">{state.error}</p>
      )}
      {state.status === "running" && state.urls.length > 0 && <ul className="space-y-1.5">
        {state.urls.map(url => <li key={url} className="flex items-center justify-between gap-2 rounded-md bg-muted/60 px-2.5 py-1.5">
          <code className="type-code min-w-0 truncate text-xs select-all">{url}</code>
          <div className="flex shrink-0 items-center gap-1">
            <IconButton size="icon-xs" label={i18n.text(messages.webServerOpenUrl)} asChild>
              <a href={url} target="_blank" rel="noopener noreferrer"><ExternalLink /></a>
            </IconButton>
            <IconButton size="icon-xs" label={i18n.text(messages.webServerCopyUrl)} onClick={() => { void copyUrl(url); }}>
              <Copy />
            </IconButton>
          </div>
        </li>)}
      </ul>}
      <div className="flex items-center justify-between gap-2 pt-1">
        <Button variant="ghost" size="sm" onClick={() => {
          navigating.current = true;
          setOpen(false);
          onSettings();
        }}>{i18n.text(messages.webServerSettings)}</Button>
        {state.status === "running" && (
          <Button variant="outline" size="sm" disabled={stopping} onClick={() => { void stopServer(); }}>
            <Square className="size-3 fill-current" />{i18n.text(messages.webServerStop)}
          </Button>
        )}
      </div>
    </PopoverContent>
  </Popover>;
}
