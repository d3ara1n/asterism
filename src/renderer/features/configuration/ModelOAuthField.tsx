import { clientUuid } from "@asterism-app/runtime/shared/client-uuid.ts";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Copy, ExternalLink, Link2 } from "lucide-react";
import type { OAuthProviderId, UiText } from "@asterism-app/sdk/contracts";
import { errorMessages } from "@asterism-app/ui/error-display";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { OAuthBrowserActions, oauthMessages, openAuthorizationBrowser } from "@asterism-app/ui/oauth-browser-actions";
import { Button } from "@asterism-app/ui/ui/button";
import { Field, FieldContent, FieldTitle } from "@asterism-app/ui/ui/field";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { StatefulButton } from "@asterism-app/ui/ui/stateful-button";
import { StatusText, type StatusTone } from "@asterism-app/ui/ui/status";
import { modelOAuthProviderFlows, type ConfigurationCommand, type ModelOAuthState } from "@asterism-app/runtime/shared/configuration";
import { errorDisplay } from "../../../shared/error-display";
import { hostCapabilities } from "../../host";
import { providersMessages as messages } from "../../messages/providers";
import { runtime } from "../../runtime";
import { Fold, FoldPresence } from "../../shared/fold";
import { useI18n } from "../../shared/i18n";
import { toast } from "../../shared/toast";
import { useVisibleClock } from "../../shared/visible-clock";

/** The draft change to the saved grant: keep it, replace it with a completed authorization, or remove it. */
export type AuthorizationChange = { kind: "keep" } | { kind: "grant"; id: string } | { kind: "remove" };
type AuthorizationWaiting =
  | { kind: "starting" }
  | { kind: "browser"; url: string; expiresAt?: number }
  | { kind: "device"; url: string; userCode: string; verificationUrl?: string; expiresAt?: number }
  | { kind: "retry" };
type AuthorizationDraft = { change: AuthorizationChange; waiting: AuthorizationWaiting | null };
const keep: AuthorizationChange = { kind: "keep" };

/** The value of the save command's authorization field: undefined keeps the saved grant and null removes it. */
export function authorizationField(change: AuthorizationChange): string | null | undefined {
  return change.kind === "grant" ? change.id : change.kind === "remove" ? null : undefined;
}

function formatCountdown(expiresAt: number, now: number): string {
  const seconds = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function displayVerificationHost(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.host}${parsed.pathname === "/" ? "" : parsed.pathname}`;
  } catch {
    return url;
  }
}

/**
 * Connecting and disconnecting edit the connection draft; the editor's Save commits the change. The editor owns a transient
 * authorization until its connection is saved, the change is discarded, or the editor closes.
 */
export function useModelOAuth() {
  const attempt = useRef<string | undefined>(undefined);
  const [draft, setDraft] = useState<AuthorizationDraft>({ change: keep, waiting: null });
  const [error, setError] = useState<UiText | null>(null);
  const release = useCallback(() => {
    const id = attempt.current;
    attempt.current = undefined;
    if (id) void runtime.configuration.execute({ type: "languageModelProvider.oauth.cancel", id }).catch(() => {});
  }, []);
  useEffect(() => release, [release]);

  const change = (next: AuthorizationChange) => { release(); setDraft({ change: next, waiting: null }); setError(null); };
  /** Cancel the authorization; the previous draft change remains. */
  const stopWaiting = () => {
    if (!draft.waiting) return;
    release();
    setDraft(previous => ({ change: previous.change.kind === "grant" ? keep : previous.change, waiting: null }));
  };
  const commit = () => { attempt.current = undefined; setDraft({ change: keep, waiting: null }); };
  const authorize = async (command: Extract<ConfigurationCommand, { type: "languageModelProvider.oauth.start" | "languageModelProvider.oauth.retry" }>) => {
    const { id } = command;
    attempt.current = id;
    setDraft(previous => ({ change: previous.change.kind === "grant" ? keep : previous.change, waiting: { kind: "starting" } }));
    setError(null);
    const fail = (message: UiText) => {
      if (attempt.current !== id) return;
      release();
      setDraft(previous => ({ ...previous, waiting: null }));
      setError(message);
    };
    try {
      const started = await runtime.configuration.execute(command);
      if (attempt.current !== id) return;
      if (!started.ok) { fail(errorDisplay(started.error)); return; }
      if (!started.authorizationUrl) { fail(errorMessages.unavailable); return; }
      const url = started.authorizationUrl;
      if (started.authorizationUserCode) {
        // Device flow displays the code first so the user can review or copy it before switching to the browser.
        setDraft(previous => ({
          ...previous,
          waiting: {
            kind: "device",
            url,
            userCode: started.authorizationUserCode!,
            verificationUrl: started.authorizationVerificationUrl,
            expiresAt: started.authorizationExpiresAt,
          },
        }));
      } else {
        setDraft(previous => ({ ...previous, waiting: { kind: "browser", url, expiresAt: started.authorizationExpiresAt } }));
        openAuthorizationBrowser(url);
      }
      const finished = await runtime.configuration.execute({ type: "languageModelProvider.oauth.finish", id });
      if (attempt.current !== id) return;
      if (!finished.ok) { fail(errorDisplay(finished.error)); return; }
      if (finished.authorizationRetry) {
        setDraft(previous => ({ ...previous, waiting: { kind: "retry" } }));
        return;
      }
      setDraft({ change: { kind: "grant", id }, waiting: null });
    } catch {
      fail(errorMessages.unavailable);
    }
  };
  const start = (provider: OAuthProviderId, connectionId: string | null) => {
    if (draft.waiting) return;
    release();
    return authorize({ type: "languageModelProvider.oauth.start", provider, connectionId, id: clientUuid() });
  };
  const retry = () => {
    const id = attempt.current;
    if (id && draft.waiting?.kind === "retry") return authorize({ type: "languageModelProvider.oauth.retry", id });
  };
  return { draft, error, start, retry, stopWaiting, change, commit };
}

/** Inline device verification panel folded beneath the account row while waiting for browser confirmation. */
function DeviceVerificationCard({ waiting, onCopyCode, onCopyLink }: {
  waiting: Extract<AuthorizationWaiting, { kind: "device" }>;
  onCopyCode(): Promise<boolean>;
  onCopyLink(): Promise<void>;
}) {
  const i18n = useI18n();
  const [opened, setOpened] = useState(false);
  const prefilled = waiting.verificationUrl !== undefined && waiting.url !== waiting.verificationUrl;
  const displayUrl = displayVerificationHost(waiting.verificationUrl ?? waiting.url);

  const openAndCopy = () => {
    // Open the browser synchronously inside the click handler so popup blockers in Web Access allow it.
    openAuthorizationBrowser(waiting.url);
    setOpened(true);
    void onCopyCode();
  };

  return <div className="surface-group mt-3 flex flex-col gap-3 p-3.5">
    <p className="type-caption text-pretty">
      {prefilled
        ? i18n.text(messages.oauthDeviceConfirmHint)
        : i18n.formatMessage(messages.oauthDeviceEnterHint, { url: displayUrl })}
    </p>
    <div className="surface-inset flex items-center justify-between gap-3 px-3.5 py-2.5">
      <code className="font-mono text-lg font-semibold tracking-[0.18em] text-foreground tabular-nums select-all" translate="no">
        {waiting.userCode}
      </code>
      <IconButton type="button" size="icon-xs" label={i18n.text(messages.oauthCopyCode)} onClick={() => { void onCopyCode(); }}>
        <Copy />
      </IconButton>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <code className="type-code min-w-0 truncate text-xs text-muted-foreground" translate="no">{displayUrl}</code>
      <div className="flex shrink-0 items-center gap-1.5">
        <IconButton type="button" size="icon-xs" label={i18n.text(messages.oauthCopyLink)} onClick={() => { void onCopyLink(); }}>
          <Link2 />
        </IconButton>
        <Button type="button" variant={opened ? "outline" : "default"} size="sm" onClick={openAndCopy}>
          <ExternalLink />{i18n.text(opened ? messages.oauthOpenVerification : messages.oauthCopyAndOpen)}
        </Button>
      </div>
    </div>
  </div>;
}

/** One account row: the status the connection will have after saving, with the action that edits it. */
export function ModelOAuthField({ provider, providerName: name, state, draft, error, onConnect, onRetry, onStopWaiting, onChange }: {
  provider: OAuthProviderId; providerName: string; state: ModelOAuthState | undefined; draft: AuthorizationDraft; error: UiText | null;
  onConnect(): void; onRetry(): void; onStopWaiting(): void; onChange(change: AuthorizationChange): void;
}) {
  const i18n = useI18n();
  const deviceFlow = modelOAuthProviderFlows[provider] === "device";
  const oauthAvailable = deviceFlow || hostCapabilities.oauth;
  const expiresAt = draft.waiting && (draft.waiting.kind === "browser" || draft.waiting.kind === "device") ? draft.waiting.expiresAt : undefined;
  const now = useVisibleClock(1000, expiresAt !== undefined);
  const remaining = expiresAt !== undefined ? formatCountdown(expiresAt, now) : null;
  const starting = draft.waiting?.kind === "starting";

  const copyCode = async () => {
    if (draft.waiting?.kind !== "device") return false;
    try {
      await navigator.clipboard.writeText(draft.waiting.userCode);
      toast.success(i18n.text(messages.oauthCodeCopied));
      return true;
    } catch {
      toast.error(i18n.text(messages.oauthCodeCopyFailed));
      return false;
    }
  };
  const copyLink = async () => {
    if (draft.waiting?.kind !== "device") return;
    try {
      await navigator.clipboard.writeText(draft.waiting.url);
      toast.success(i18n.text(messages.oauthLinkCopied));
    } catch {
      toast.error(i18n.text(messages.oauthLinkCopyFailed));
    }
  };

  const connect = (label: string) => <StatefulButton type="button" variant="outline" size="sm" busy={starting} disabled={!oauthAvailable} onClick={onConnect}>{label}</StatefulButton>;
  const undo = <Button type="button" variant="ghost" size="sm" onClick={() => onChange(keep)}>{i18n.text(messages.oauthUndo)}</Button>;
  const cancel = <Button type="button" variant="ghost" size="sm" onClick={onStopWaiting}>{i18n.text(commonMessages.cancel)}</Button>;

  let tone: StatusTone;
  let statusText: string;
  let actions: ReactNode;

  if (draft.waiting?.kind === "retry") {
    tone = "warning";
    statusText = i18n.text(messages.oauthRetryNeeded);
    actions = <>
      <Button type="button" variant="outline" size="sm" disabled={!oauthAvailable} onClick={onRetry}>{i18n.text(messages.oauthRetry)}</Button>
      {cancel}
    </>;
  } else if (draft.waiting?.kind === "device") {
    tone = "progress";
    statusText = remaining
      ? i18n.formatMessage(messages.oauthDeviceWaiting, { time: remaining })
      : i18n.text(messages.oauthWaiting);
    actions = cancel;
  } else if (draft.waiting?.kind === "browser") {
    tone = "progress";
    statusText = remaining
      ? i18n.formatMessage(messages.oauthWaitingRemaining, { time: remaining })
      : i18n.text(messages.oauthWaiting);
    actions = <OAuthBrowserActions url={draft.waiting.url} onCancel={onStopWaiting} />;
  } else if (draft.change.kind === "grant") {
    tone = "success";
    statusText = i18n.text(messages.oauthNeedsSave);
    actions = undo;
  } else if (draft.change.kind === "remove") {
    tone = "neutral";
    statusText = i18n.text(messages.oauthRemovesOnSave);
    actions = <>{undo}{connect(i18n.formatMessage(messages.oauthConnect, { provider: name }))}</>;
  } else if (state === "connected") {
    tone = "success";
    statusText = i18n.text(messages.oauthConnected);
    actions = <Button type="button" variant="outline" size="sm" onClick={() => onChange({ kind: "remove" })}>{i18n.text(messages.oauthDisconnect)}</Button>;
  } else if (state === "reauthorize") {
    tone = "warning";
    statusText = i18n.text(messages.oauthNeedsReconnect);
    actions = connect(i18n.text(messages.oauthReconnect));
  } else {
    tone = "neutral";
    statusText = i18n.text(messages.oauthNotConnected);
    actions = connect(i18n.formatMessage(messages.oauthConnect, { provider: name }));
  }

  return <div>
    <Field orientation="horizontal" className="items-center">
      <FieldContent className="min-w-0 gap-1">
        <FieldTitle>{i18n.formatMessage(messages.oauthAccount, { provider: name })}</FieldTitle>
        <span role="status"><StatusText tone={tone} className={remaining ? "tabular-nums" : undefined}>{statusText}</StatusText></span>
        {!oauthAvailable && <p className="type-caption">{i18n.text(oauthMessages.desktopOnly)}</p>}
        {error && <StatusText tone="error">{i18n.text(error)}</StatusText>}
      </FieldContent>
      <div className="flex shrink-0 items-center gap-2">{actions}</div>
    </Field>
    <FoldPresence>
      {draft.waiting?.kind === "device" && <Fold key={draft.waiting.userCode}>
        <DeviceVerificationCard waiting={draft.waiting} onCopyCode={copyCode} onCopyLink={copyLink} />
      </Fold>}
    </FoldPresence>
  </div>;
}