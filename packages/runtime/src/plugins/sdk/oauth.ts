import { randomUUID } from "node:crypto";
import { PluginApiError, type Lifetime, type OAuthAuthorizationCodeHandle, type OAuthAuthorizationCodeOptions, type OAuthCallbackHandle, type OAuthCallbackOptions, type OAuthServices } from "@asterism-app/sdk/runtime";
import { startAuthorizationCode as startLoopbackAuthorizationCode } from "../../oauth/authorization-code.ts";
import { authorizationTimeoutMs, loopbackCallback } from "../../oauth/callback.ts";

const defaultCallbackPath = "/oauth/callback";

function normalizePath(path: string | undefined): string {
  const value = path ?? defaultCallbackPath;
  if (!value.startsWith("/") || /[?#\s]/u.test(value)) {
    throw new PluginApiError("invalid_argument", "OAuth callback path must start with '/' and omit query, fragment, and whitespace characters.");
  }
  return value;
}

function normalizePort(port: number | undefined): number {
  const value = port ?? 0;
  if (!Number.isInteger(value) || value < 0 || value > 65535) {
    throw new PluginApiError("invalid_argument", "OAuth callback port must be an integer between 0 and 65535.");
  }
  return value;
}

function normalizeState(state: string | undefined): string {
  if (state === undefined) return randomUUID();
  if (!state.trim()) throw new PluginApiError("invalid_argument", "OAuth callback state must be non-empty.");
  return state;
}

function normalizeTimeout(timeoutMs: number | null | undefined): number | null {
  if (timeoutMs === null) return null;
  const value = timeoutMs ?? authorizationTimeoutMs;
  if (!Number.isFinite(value) || value <= 0) {
    throw new PluginApiError("invalid_argument", "OAuth callback timeoutMs must be a positive finite number or null.");
  }
  return value;
}

function normalizeEndpoint(endpoint: string): string {
  let url: URL;
  try { url = new URL(endpoint); } catch {
    throw new PluginApiError("invalid_argument", "OAuth authorization endpoint must be a valid http or https URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new PluginApiError("invalid_argument", "OAuth authorization endpoint must use http or https.");
  }
  return url.toString();
}

function toSearchParams(parameters: OAuthAuthorizationCodeOptions["parameters"]): URLSearchParams {
  if (!parameters) return new URLSearchParams();
  return parameters instanceof URLSearchParams ? new URLSearchParams(parameters) : new URLSearchParams(Object.entries(parameters));
}

function createDeadlineSignal(lifetime: Lifetime, caller: AbortSignal | undefined, timeoutMs: number | null) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timeoutController: AbortController | undefined;
  const signals: AbortSignal[] = [lifetime.signal];
  if (caller) signals.push(caller);
  if (timeoutMs !== null) {
    timeoutController = new AbortController();
    timer = setTimeout(() => {
      timeoutController?.abort(new PluginApiError("unavailable", "OAuth authorization timed out."));
    }, timeoutMs);
    timer.unref?.();
    signals.push(timeoutController.signal);
  }
  const signal = signals.length === 1 ? signals[0]! : AbortSignal.any(signals);
  return {
    signal,
    dispose() { if (timer !== undefined) { clearTimeout(timer); timer = undefined; } },
  };
}

/** Bind host OAuth loopback callback primitives to one plugin's availability and lifetime cleanup. */
export function bindOAuth(lifetime: Lifetime, checkAvailable: () => void): OAuthServices {
  const active = new Set<() => Promise<void>>();
  lifetime.defer(async () => {
    const closers = [...active];
    active.clear();
    await Promise.allSettled(closers.map(close => close()));
  });

  function track(rawClose: () => Promise<void>, result: Promise<URLSearchParams>, disposeTimer: () => void) {
    const close = () => {
      disposeTimer();
      return rawClose().finally(() => { active.delete(close); });
    };
    active.add(close);
    void result.then(() => undefined, () => undefined).finally(() => {
      disposeTimer();
      void rawClose().finally(() => { active.delete(close); }).catch(() => {});
    });
    return close;
  }

  return {
    async listenCallback(options: OAuthCallbackOptions = {}): Promise<OAuthCallbackHandle> {
      checkAvailable();
      const path = normalizePath(options.path);
      const port = normalizePort(options.port);
      const state = normalizeState(options.state);
      const timeoutMs = normalizeTimeout(options.timeoutMs);
      const { signal, dispose } = createDeadlineSignal(lifetime, options.signal, timeoutMs);
      const callback = loopbackCallback({ port, path, state, signal });
      let redirectUri: string;
      try {
        redirectUri = await callback.start();
      } catch (error) {
        dispose();
        throw new PluginApiError("unavailable", error instanceof Error ? error.message : "The local OAuth callback listener could not be started.");
      }
      const close = track(callback.close, callback.result, dispose);
      return { redirectUri, state, result: callback.result, close };
    },

    async startAuthorizationCode(options: OAuthAuthorizationCodeOptions): Promise<OAuthAuthorizationCodeHandle> {
      checkAvailable();
      const endpoint = normalizeEndpoint(options.endpoint);
      const redirectPath = normalizePath(options.path);
      const port = normalizePort(options.port);
      const timeoutMs = normalizeTimeout(options.timeoutMs);
      const parameters = toSearchParams(options.parameters);
      const pkce = options.pkce ?? true;
      const { signal, dispose } = createDeadlineSignal(lifetime, options.signal, timeoutMs);
      let started: Awaited<ReturnType<typeof startLoopbackAuthorizationCode>>;
      try {
        started = await startLoopbackAuthorizationCode({ endpoint, redirectPath, port, parameters, pkce, signal });
      } catch (error) {
        dispose();
        throw new PluginApiError("unavailable", error instanceof Error ? error.message : "The local OAuth callback listener could not be started.");
      }
      const close = track(started.close, started.callback, dispose);
      return {
        url: started.url,
        redirectUri: started.redirectUri,
        state: started.state,
        ...(started.verifier !== undefined ? { verifier: started.verifier } : {}),
        result: started.callback,
        close,
      };
    },
  };
}
