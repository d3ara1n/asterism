import { clientUuid } from "@asterism-app/runtime/shared/client-uuid.ts";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { OAuthProviderId, UiText } from "@asterism-app/sdk/contracts";
import { errorMessages } from "@asterism-app/ui/error-display";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { Button } from "@asterism-app/ui/ui/button";
import { Field, FieldContent, FieldTitle } from "@asterism-app/ui/ui/field";
import { StatusText, type StatusTone } from "@asterism-app/ui/ui/status";
import type { ConfigurationCommand, ModelOAuthState } from "@asterism-app/runtime/shared/configuration";
import { errorDisplay } from "../../../shared/error-display";
import { providersMessages as messages } from "../../messages/providers";
import { runtime } from "../../runtime";
import { useI18n } from "../../shared/i18n";
import { OAuthBrowserActions, oauthMessages, openAuthorizationBrowser } from "@asterism-app/ui/oauth-browser-actions";
import { hostCapabilities } from "../../host";

/** The draft change to the saved grant: keep it, replace it with a completed authorization, or remove it. */
export type AuthorizationChange = { kind: "keep" } | { kind: "grant"; id: string } | { kind: "remove" };
type AuthorizationDraft = { change: AuthorizationChange; waiting: { kind: "browser"; url: string | null; userCode?: string } | { kind: "retry" } | null };
const keep: AuthorizationChange = { kind: "keep" };

/** The value of the save command's authorization field: undefined keeps the saved grant and null removes it. */
export function authorizationField(change: AuthorizationChange): string | null | undefined {
  return change.kind === "grant" ? change.id : change.kind === "remove" ? null : undefined;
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
    setDraft(previous => ({ change: previous.change.kind === "grant" ? keep : previous.change, waiting: { kind: "browser", url: null } }));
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
      setDraft(previous => ({ ...previous, waiting: { kind: "browser", url, userCode: started.authorizationUserCode } }));
      openAuthorizationBrowser(url);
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

/** One account row: the status the connection will have after saving, with the action that edits it. */
export function ModelOAuthField({ providerName: name, state, draft, error, onConnect, onRetry, onStopWaiting, onChange }: {
  providerName: string; state: ModelOAuthState | undefined; draft: AuthorizationDraft; error: UiText | null;
  onConnect(): void; onRetry(): void; onStopWaiting(): void; onChange(change: AuthorizationChange): void;
}) {
  const i18n = useI18n();
  const oauthAvailable = hostCapabilities.oauth;
  const connect = (label: string) => <Button type="button" variant="outline" size="sm" disabled={!oauthAvailable} onClick={onConnect}>{label}</Button>;
  const undo = <Button type="button" variant="ghost" size="sm" onClick={() => onChange(keep)}>{i18n.text(messages.oauthUndo)}</Button>;
  const cancel = <Button type="button" variant="ghost" size="sm" onClick={onStopWaiting}>{i18n.text(commonMessages.cancel)}</Button>;
  const [tone, status, actions]: [StatusTone, UiText, ReactNode] = draft.waiting?.kind === "retry"
    ? ["warning", messages.oauthRetryNeeded, <>
      <Button type="button" variant="outline" size="sm" disabled={!oauthAvailable} onClick={onRetry}>{i18n.text(messages.oauthRetry)}</Button>
      {cancel}
    </>]
    : draft.waiting?.kind === "browser"
    ? ["progress", messages.oauthWaiting, <OAuthBrowserActions url={draft.waiting.url} onCancel={onStopWaiting} />]
    : draft.change.kind === "grant" ? ["success", messages.oauthNeedsSave, undo]
      : draft.change.kind === "remove" ? ["neutral", messages.oauthRemovesOnSave, <>{undo}{connect(i18n.formatMessage(messages.oauthConnect, { provider: name }))}</>]
        : state === "connected" ? ["success", messages.oauthConnected,
          <Button type="button" variant="outline" size="sm" onClick={() => onChange({ kind: "remove" })}>{i18n.text(messages.oauthDisconnect)}</Button>]
          : state === "reauthorize" ? ["warning", messages.oauthNeedsReconnect, connect(i18n.text(messages.oauthReconnect))]
            : ["neutral", messages.oauthNotConnected, connect(i18n.formatMessage(messages.oauthConnect, { provider: name }))];
  return <Field orientation="horizontal" className="items-center">
    <FieldContent className="min-w-0 gap-1">
      <FieldTitle>{i18n.formatMessage(messages.oauthAccount, { provider: name })}</FieldTitle>
      <span role="status"><StatusText tone={tone}>{i18n.text(status)}</StatusText></span>
      {draft.waiting?.kind === "browser" && draft.waiting.userCode && <p className="type-caption">
        {i18n.text(messages.oauthUserCode)} <code className="select-all">{draft.waiting.userCode}</code>
      </p>}
      {!oauthAvailable && <p className="type-caption">{i18n.text(oauthMessages.desktopOnly)}</p>}
      {error && <StatusText tone="error">{i18n.text(error)}</StatusText>}
    </FieldContent>
    <div className="flex shrink-0 items-center gap-2">{actions}</div>
  </Field>;
}
