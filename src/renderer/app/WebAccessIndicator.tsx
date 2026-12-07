import { useId, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Radio } from "lucide-react";
import { Button } from "@asterism-app/ui/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@asterism-app/ui/ui/popover";
import { Spinner } from "@asterism-app/ui/ui/spinner";
import { StatusIcon, StatusText } from "@asterism-app/ui/ui/status";
import { Tooltip, TooltipContent, TooltipTrigger } from "@asterism-app/ui/ui/tooltip";
import { formatServerUrl } from "../../shared/web-server";
import { webAccessMessages as messages } from "../messages/web-access";
import { useI18n } from "../shared/i18n";
import { fadeTransition } from "../shared/weave/motion";
import { hostCapabilities } from "../host";
import { useWebAccess } from "../features/web-access/state";
import {
  WebAccessEndpointList, WebAccessNetworkWarning, formatWebAccessSummary,
  webAccessStatusTone,
} from "../features/web-access/controls";

/** Quiet titlebar status entry for desktop Web access; stays visible while its popover is open so stopping can be undone in place. */
export function WebAccessIndicator({ onSettings }: { onSettings: () => void }) {
  if (!hostCapabilities.webServer) return null;
  return <WebAccessIndicatorContent onSettings={onSettings} />;
}

function WebAccessIndicatorContent({ onSettings }: { onSettings: () => void }) {
  const i18n = useI18n();
  const { state, actionError, busy, saving, disconnecting, toggle, retryStart, disconnectClients } = useWebAccess();
  const [open, setOpen] = useState(false);
  const navigating = useRef(false);
  const titleId = useId();

  if (!state) return null;
  if (!open && state.status === "stopped") return null;

  const tone = webAccessStatusTone[state.status];
  const { statusLabel, label, tooltip } = formatWebAccessSummary(state, i18n);

  return <Popover open={open} onOpenChange={setOpen}>
    <Tooltip>
      <TooltipTrigger asChild>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="icon-xs" className="shrink-0" aria-label={label}>
            <span className="relative size-4" aria-hidden="true">
              <AnimatePresence initial={false}>
                <motion.span key={state.status} className="absolute inset-0 flex items-center justify-center"
                  initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={fadeTransition}>
                  <StatusIcon tone={tone} icon={state.status === "running" || state.status === "stopped" ? Radio : undefined} className="size-4" />
                </motion.span>
              </AnimatePresence>
            </span>
          </Button>
        </PopoverTrigger>
      </TooltipTrigger>
      <TooltipContent>{tooltip}</TooltipContent>
    </Tooltip>
    <PopoverContent side="bottom" align="start" className="w-80 space-y-3" aria-labelledby={titleId}
      onCloseAutoFocus={event => {
        if (navigating.current) {
          event.preventDefault();
          navigating.current = false;
        }
      }}>
      <div className="flex items-center justify-between gap-2">
        <h2 id={titleId} className="type-section">{i18n.text(messages.title)}</h2>
        <StatusText tone={tone} icon={state.status === "running" ? Radio : undefined}>{statusLabel}</StatusText>
      </div>

      {state.status === "running" && <>
        <div className="flex items-center justify-between gap-2">
          <p className="type-caption">{i18n.formatMessage(messages.connections, { count: state.clientCount })}</p>
          {state.clientCount > 0 && (
            <Button variant="ghost" size="xs" disabled={busy} aria-busy={disconnecting}
              onClick={() => { void disconnectClients(); }}>
              {disconnecting && <Spinner data-icon="inline-start" />}
              {i18n.text(messages.disconnectAll)}
            </Button>
          )}
        </div>
        <WebAccessEndpointList endpoints={state.endpoints} compact />
        <WebAccessNetworkWarning host={state.preference.host} />
      </>}

      {state.status === "error" && state.error && (
        <p className="type-caption text-destructive select-text wrap-anywhere">{state.error}</p>
      )}

      {state.status === "stopped" && (
        <p className="type-caption font-mono" translate="no">
          {formatServerUrl(state.preference.host, state.preference.port)}
        </p>
      )}

      {actionError && <p role="alert" className="type-caption text-destructive">{i18n.text(actionError)}</p>}

      <div className="flex items-center justify-between gap-2 pt-1">
        <Button variant="ghost" size="sm" onClick={() => {
          navigating.current = true;
          setOpen(false);
          onSettings();
        }}>{i18n.text(messages.settings)}</Button>
        {state.status === "running" && (
          <Button variant="outline" size="sm" disabled={busy} aria-busy={saving} onClick={() => { void toggle(false); }}>
            {saving && <Spinner data-icon="inline-start" />}
            {i18n.text(messages.stop)}
          </Button>
        )}
        {state.status === "stopped" && (
          <Button size="sm" disabled={busy} aria-busy={saving} onClick={() => { void toggle(true); }}>
            {saving && <Spinner data-icon="inline-start" />}
            {i18n.text(messages.start)}
          </Button>
        )}
        {state.status === "error" && (
          <Button variant="outline" size="sm" disabled={busy} aria-busy={saving} onClick={() => { void retryStart(); }}>
            {saving && <Spinner data-icon="inline-start" />}
            {i18n.text(messages.retry)}
          </Button>
        )}
      </div>
    </PopoverContent>
  </Popover>;
}
