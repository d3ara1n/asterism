import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { UiText } from "@asterism-app/sdk/contracts";
import { failureDisplay } from "@asterism-app/ui/error-display";
import type { WebServerPreference, WebServerSetPasswordInput, WebServerState } from "@asterism-app/runtime/shared/web-server";
import { webAccessMessages as messages } from "../../messages/web-access";
import { host, hostCapabilities } from "../../host";

type Operation = "set" | "disconnect" | "set-password" | "clear-password" | "revoke-all" | `revoke:${string}`;

function useWebAccessService() {
  const [state, setState] = useState<WebServerState | null>(null);
  const [loadError, setLoadError] = useState<UiText | null>(null);
  const [actionError, setActionError] = useState<UiText | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState<ReadonlySet<Operation>>(new Set());
  const inFlight = useRef(new Set<Operation>());
  const latest = useRef<WebServerState | null>(null);

  useEffect(() => {
    if (!hostCapabilities.webServer) return;
    let active = true;
    const accept = (value: WebServerState) => {
      if (!active) return;
      latest.current = value;
      setState(value);
      setLoadError(null);
    };
    const stop = host.webServer.onChanged(accept);
    void host.webServer.get().then(accept).catch(error => {
      if (active) setLoadError(failureDisplay(error, messages.loadFailed));
    });
    return () => { active = false; stop(); };
  }, [attempt]);

  const perform = useCallback(async (
    operation: Operation,
    fallback: UiText,
    action: () => Promise<WebServerState>,
    report: (error: UiText | null) => void = setActionError,
  ): Promise<WebServerState | null> => {
    if (inFlight.current.has(operation)) return null;
    inFlight.current.add(operation);
    setPending(new Set(inFlight.current));
    report(null);
    try {
      const value = await action();
      latest.current = value;
      setState(value);
      return value;
    } catch (error) {
      report(failureDisplay(error, fallback));
      return null;
    } finally {
      inFlight.current.delete(operation);
      setPending(new Set(inFlight.current));
    }
  }, []);

  const set = useCallback(
    (preference: WebServerPreference) => perform("set", messages.saveFailed, () => host.webServer.set(preference)),
    [perform],
  );

  const toggle = useCallback((enabled: boolean) => {
    const current = latest.current;
    if (!current) return Promise.resolve(null);
    return set({ ...current.preference, enabled });
  }, [set]);

  const retryStart = useCallback(() => {
    const current = latest.current;
    if (!current) return Promise.resolve(null);
    return set({ ...current.preference, enabled: true });
  }, [set]);

  const disconnectClients = useCallback(
    () => perform("disconnect", messages.disconnectFailed, () => host.webServer.disconnectClients()),
    [perform],
  );

  const setPassword = useCallback(
    (input: WebServerSetPasswordInput) => perform("set-password", messages.authSaveFailed, () => host.webServer.setPassword(input)),
    [perform],
  );

  const clearPassword = useCallback(
    (report: (error: UiText | null) => void) => perform("clear-password", messages.authRemoveFailed, () => host.webServer.clearPassword(), report),
    [perform],
  );

  const revokeSession = useCallback(
    (sessionId: string) => perform(`revoke:${sessionId}`, messages.authRevokeFailed, () => host.webServer.revokeSession(sessionId)),
    [perform],
  );

  const revokeAllSessions = useCallback(
    (report: (error: UiText | null) => void) => perform("revoke-all", messages.authRevokeFailed, () => host.webServer.revokeAllSessions(), report),
    [perform],
  );

  const retryLoad = useCallback(() => {
    setLoadError(null);
    setAttempt(value => value + 1);
  }, []);

  const saving = pending.has("set");
  const disconnecting = pending.has("disconnect");
  const savingPassword = pending.has("set-password");
  const clearingPassword = pending.has("clear-password");
  const revokingAll = pending.has("revoke-all");
  const isRevokingSession = useCallback((sessionId: string) => pending.has(`revoke:${sessionId}`), [pending]);

  return {
    state,
    loadError,
    actionError,
    saving,
    disconnecting,
    savingPassword,
    clearingPassword,
    revokingAll,
    isRevokingSession,
    busy: saving || disconnecting || state?.status === "starting",
    retryLoad,
    set,
    toggle,
    retryStart,
    disconnectClients,
    setPassword,
    clearPassword,
    revokeSession,
    revokeAllSessions,
  };
}

const WebAccessContext = createContext<ReturnType<typeof useWebAccessService> | null>(null);

/** Titlebar, settings page, and application commands share one subscription to the desktop Web server state. */
export function WebAccessProvider({ children }: { children: ReactNode }) {
  const service = useWebAccessService();
  return <WebAccessContext.Provider value={service}>{children}</WebAccessContext.Provider>;
}

export function useWebAccess() {
  const service = useContext(WebAccessContext);
  if (!service) throw new Error("WebAccessProvider is required.");
  return service;
}
