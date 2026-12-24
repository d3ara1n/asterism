import { Check, CircleArrowUp, Copy, LogOut, Monitor, Moon, Radio, RefreshCw, Sun, SunMoon } from "lucide-react";
import type { UiMessage } from "@asterism-app/sdk/contracts";
import type { I18n, RendererCommand, RendererCommandContext, RendererCommandGroup } from "@asterism-app/sdk/renderer";
import { Progress } from "@asterism-app/ui/ui/progress";
import { Spinner } from "@asterism-app/ui/ui/spinner";
import { commandsMessages } from "../../messages/commands";
import { appearanceMessages } from "../../messages/appearance";
import { settingsMessages } from "../../messages/settings";
import { updatesMessages } from "../../messages/updates";
import { webAccessMessages } from "../../messages/web-access";
import { useI18n } from "../../shared/i18n";
import { hostCapabilities } from "../../host";
import { useAppearance, useAppearanceAction, useAppearanceReadState } from "../appearance/state";
import { useUpdates } from "../updates/state";
import { useUpdateSummary } from "../updates/controls";
import { useWebAccess } from "../web-access/state";
import { useBrowserWebAuth } from "../web-access/browser-auth";
import { copyWebAccessUrl, formatWebAccessSummary } from "../web-access/controls";

function commandKeywords(i18n: I18n, ...messages: UiMessage[]): string[] {
  return [...new Set(messages.flatMap(message => [i18n.text(message), message.defaultMessage]))];
}

const themeOptions = [
  { mode: "system", label: appearanceMessages.system, Icon: Monitor },
  { mode: "light", label: appearanceMessages.light, Icon: Sun },
  { mode: "dark", label: appearanceMessages.dark, Icon: Moon },
] as const;

function useThemeCommand(): RendererCommand {
  const i18n = useI18n();
  const appearance = useAppearance();
  const { ready, error } = useAppearanceReadState();
  const { busy, save } = useAppearanceAction();
  const current = themeOptions.find(option => option.mode === appearance.mode)!;
  // The row names the setting; the detail states its saved value once, and the nested page marks it with a check.
  return {
    id: "theme", label: commandsMessages.theme,
    icon: busy ? <Spinner /> : <SunMoon />, disabled: !ready || busy,
    keywords: commandKeywords(i18n, appearanceMessages.mode, ...themeOptions.map(option => option.label)),
    detail: error ? <span className="text-destructive">{i18n.text(error)}</span> : i18n.text(current.label),
    children: themeOptions.map(({ mode, label, Icon }) => ({
      id: mode, label, icon: <Icon />, current: appearance.mode === mode,
      onAction: () => { if (mode !== appearance.mode) void save({ mode }); },
    })),
  };
}

function useUpdateCommand(context: RendererCommandContext): RendererCommand {
  const i18n = useI18n();
  const { state, failure, checking, installing, check, showDetails } = useUpdates();
  const summary = useUpdateSummary();
  const target = !!state?.availableVersion;
  const downloading = state?.status === "downloading";
  const busy = checking || installing;
  const detail = failure?.detail ?? state?.error;
  return {
    id: "updates", label: installing ? updatesMessages.restarting : target ? updatesMessages.view : updatesMessages.check,
    keywords: commandKeywords(i18n, updatesMessages.title, updatesMessages.check, updatesMessages.install),
    icon: busy ? <Spinner /> : target ? <CircleArrowUp /> : state?.status === "current" ? <Check /> : <RefreshCw />,
    disabled: state?.enabled === false || installing || (!target && checking),
    detail: <div className="flex min-w-0 flex-col gap-1.5" role="status">
      <span className="flex items-center gap-2">
        <span className={failure || state?.status === "error" ? "text-destructive" : undefined}>{summary}</span>
        {state?.availableVersion && <span className="tabular-nums">{state.availableVersion}</span>}
        {downloading && <span className="ml-auto tabular-nums">{i18n.formatNumber(Math.floor(state.progress) / 100, { style: "percent" })}</span>}
      </span>
      {downloading && <Progress value={state.progress} aria-label={i18n.text(updatesMessages.downloading)} className="h-1" />}
      {detail && <span className="break-words text-destructive">{detail}</span>}
    </div>,
    // Update work belongs to the application service and continues when the palette closes.
    onAction: () => { if (target) { context.close(); showDetails(); } else void check(); },
  };
}

function useWebAccessCommands(context: RendererCommandContext): RendererCommand[] {
  const i18n = useI18n();
  const { state, actionError, busy, toggle } = useWebAccess();
  const browserAuth = useBrowserWebAuth();
  if (!hostCapabilities.webServer) {
    if (!browserAuth.signedIn) return [];
    return [{
      id: "web-access-sign-out",
      label: webAccessMessages.authCommandSignOut,
      keywords: commandKeywords(i18n, webAccessMessages.title, webAccessMessages.authSignOut),
      icon: browserAuth.signingOut ? <Spinner /> : <LogOut />,
      disabled: browserAuth.signingOut,
      onAction: () => {
        context.close();
        void browserAuth.signOut();
      },
    }];
  }
  const enabled = state?.preference.enabled ?? false;
  const primaryUrl = state?.status === "running" ? state.endpoints[0]?.url : undefined;
  const summary = state ? formatWebAccessSummary(state, i18n) : null;
  const detailText = actionError
    ? i18n.text(actionError)
    : state?.status === "error" && state.error
      ? state.error
      : state?.status === "running"
        ? [
          state.clientCount > 0 ? i18n.formatMessage(webAccessMessages.connectionsShort, { count: state.clientCount }) : null,
          primaryUrl ?? null,
        ].filter(Boolean).join(" · ") || summary?.statusLabel
        : summary?.statusLabel;
  const isError = !!actionError || state?.status === "error";
  return [
    {
      id: "web-access-toggle",
      label: enabled ? webAccessMessages.commandTurnOff : webAccessMessages.commandTurnOn,
      keywords: commandKeywords(i18n, webAccessMessages.title, webAccessMessages.enable),
      icon: busy ? <Spinner /> : <Radio />,
      disabled: !state || busy,
      detail: detailText ? <span className={isError ? "text-destructive" : undefined}>{detailText}</span> : undefined,
      onAction: () => { void toggle(!enabled); },
    },
    {
      id: "web-access-copy",
      when: !!primaryUrl,
      label: webAccessMessages.commandCopyUrl,
      keywords: commandKeywords(i18n, webAccessMessages.title, webAccessMessages.copyUrl),
      icon: <Copy />,
      detail: primaryUrl,
      onAction: () => {
        if (!primaryUrl) return;
        context.close();
        void copyWebAccessUrl(primaryUrl, i18n);
      },
    },
  ];
}

export const settingsCommands: RendererCommandGroup = {
  id: "settings", label: settingsMessages.settings,
  useCommands(context: RendererCommandContext) {
    return [useThemeCommand(), useUpdateCommand(context), ...useWebAccessCommands(context)];
  },
};
