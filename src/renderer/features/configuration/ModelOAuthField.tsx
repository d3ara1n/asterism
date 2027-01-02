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
import { modelOAuthProviderFlows, type ConfigurationCommand, type ModelAuthorizationPrompt, type ModelOAuthState } from "@asterism-app/runtime/shared/configuration";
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
type AuthorizationDraft = { change: AuthorizationChange; waiting: { kind: "starting" } | ModelAuthorizationPrompt | null };
const keep: AuthorizationChange = { kind: "keep" };

/** The value of the save command's authorization field: undefined keeps the saved grant and null removes it. */
export function authorizationField(change: AuthorizationChange): string | null | undefined {
  return change.kind === "grant" ? change.id : change.kind === "remove" ? null : undefined;
}

function formatCountdown(expiresAt: number, now: number): string {
  const seconds = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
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
    setDraft(previous => ({ ...previous, waiting: null }));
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
      const prompt = started.authorizationPrompt;
      if (!prompt || prompt.kind === "retry") { fail(errorMessages.unavailable); return; }
      setDraft(previous => ({ ...previous, waiting: prompt }));
      if (prompt.kind === "callback") openAuthorizationBrowser(prompt.url);
      const finished = await runtime.configuration.execute({ type: "languageModelProvider.oauth.finish", id });
      if (attempt.current !== id) return;
      if (!finished.ok) { fail(errorDisplay(finished.error)); return; }
      const next = finished.authorizationPrompt;
      if (next) setDraft(previous => ({ ...previous, waiting: next }));
      else setDraft({ change: { kind: "grant", id }, waiting: null });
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
function DeviceVerificationCard({ prompt }: { prompt: Extract<ModelAuthorizationPrompt, { kind: "device" }> }) {
  const i18n = useI18n();
  const canCopy = typeof navigator.clipboard?.writeText === "function";
  const copy = async (text: string, success: UiText, failure: UiText) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(i18n.text(success));
    } catch {
      toast.error(i18n.text(failure));
    }
  };
  const copyCode = () => { void copy(prompt.userCode, messages.oauthCodeCopied, messages.oauthCodeCopyFailed); };
  const copyLink = () => { void copy(prompt.url, messages.oauthLinkCopied, messages.oauthLinkCopyFailed); };
  const openVerification = () => {
    // Start copying while the document has focus, then open the browser in the same click.
    if (canCopy) copyCode();
    openAuthorizationBrowser(prompt.url);
  };

  return <div className="surface-group mt-3 flex flex-col gap-3 p-3.5">
    <p className="type-caption text-pretty wrap-anywhere">
      {prompt.url !== prompt.verificationUrl
        ? i18n.text(messages.oauthDeviceConfirmHint)
        : i18n.formatMessage(messages.oauthDeviceEnterHint, { url: prompt.verificationUrl })}
    </p>
    <div className="surface-inset flex items-center justify-between gap-3 px-3.5 py-2.5">
      <code className="font-mono text-lg font-semibold tracking-[0.18em] text-foreground tabular-nums select-all wrap-anywhere" translate="no">
        {prompt.userCode}
      </code>
      {canCopy && <IconButton type="button" size="icon-xs" label={i18n.text(messages.oauthCopyCode)} onClick={copyCode}>
        <Copy />
      </IconButton>}
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <code className="type-code min-w-0 text-xs text-muted-foreground select-all wrap-anywhere" translate="no">{prompt.url}</code>
      <div className="flex shrink-0 items-center gap-1.5">
        {canCopy && <IconButton type="button" size="icon-xs" label={i18n.text(messages.oauthCopyLink)} onClick={copyLink}>
          <Link2 />
        </IconButton>}
        <Button type="button" size="sm" onClick={openVerification}>
          <ExternalLink />{i18n.text(canCopy ? messages.oauthCopyAndOpen : messages.oauthOpenVerification)}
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
  const oauthAvailable = modelOAuthProviderFlows[provider] === "device" || hostCapabilities.oauth;
  const { waiting } = draft;
  const active = waiting?.kind === "callback" || waiting?.kind === "device";
  const now = useVisibleClock(1000, active);
  const starting = waiting?.kind === "starting";

  const connect = (label: string) => <StatefulButton type="button" variant="outline" size="sm" busy={starting} disabled={!oauthAvailable} onClick={onConnect}>{label}</StatefulButton>;
  const undo = <Button type="button" variant="ghost" size="sm" onClick={() => onChange(keep)}>{i18n.text(messages.oauthUndo)}</Button>;
  const cancel = <Button type="button" variant="ghost" size="sm" onClick={onStopWaiting}>{i18n.text(commonMessages.cancel)}</Button>;

  let tone: StatusTone;
  let statusText: string;
  let actions: ReactNode;

  if (waiting?.kind === "retry") {
    tone = "warning";
    statusText = i18n.text(messages.oauthRetryNeeded);
    actions = <>
      <Button type="button" variant="outline" size="sm" disabled={!oauthAvailable} onClick={onRetry}>{i18n.text(messages.oauthRetry)}</Button>
      {cancel}
    </>;
  } else if (active) {
    tone = "progress";
    statusText = i18n.formatMessage(waiting.kind === "device" ? messages.oauthDeviceWaiting : messages.oauthWaitingRemaining,
      { time: formatCountdown(waiting.expiresAt, now) });
    actions = waiting.kind === "device" ? cancel : <OAuthBrowserActions url={waiting.url} onCancel={onStopWaiting} />;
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
        <span role="status"><StatusText tone={tone} className={active ? "tabular-nums" : undefined}>{statusText}</StatusText></span>
        {!oauthAvailable && <p className="type-caption">{i18n.text(oauthMessages.desktopOnly)}</p>}
        {error && <StatusText tone="error">{i18n.text(error)}</StatusText>}
      </FieldContent>
      <div className="flex shrink-0 items-center gap-2">{actions}</div>
    </Field>
    <FoldPresence>
      {waiting?.kind === "device" && <Fold key={waiting.userCode}>
        <DeviceVerificationCard prompt={waiting} />
      </Fold>}
    </FoldPresence>
  </div>;
}