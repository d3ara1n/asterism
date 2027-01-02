import type { OAuthProviderId } from "@asterism-app/sdk/contracts";
import { authorizationTimeoutMs } from "../oauth/callback.ts";
import { reportOAuthFailure } from "../oauth/diagnostics.ts";
import { modelOAuthProviderFlows, modelOAuthProviderNames, type ModelAuthorizationPrompt } from "../shared/configuration.ts";
import { modelOAuthMessages as messages } from "../shared/model-oauth-messages.ts";
import { ConfigurationError } from "./errors.ts";
import { OAuthReauthorization, type ModelAuthorization, type ModelOAuthAdapter, type ModelOAuthData } from "./oauth/adapter.ts";
import { chatgptOAuth } from "./oauth/chatgpt.ts";
import { huggingFaceOAuth } from "./oauth/huggingface.ts";
import { xaiOAuth } from "./oauth/xai.ts";

const adapters = { chatgpt: chatgptOAuth, huggingface: huggingFaceOAuth, xai: xaiOAuth } satisfies Record<OAuthProviderId, ModelOAuthAdapter>;
const unavailable = (message: string) => new ConfigurationError("unavailable", message);
function failure(stage: keyof typeof messages, provider?: OAuthProviderId) {
  reportOAuthFailure(provider ? modelOAuthProviderNames[provider] : "Model", stage);
  return new ConfigurationError("unavailable", messages[stage].defaultMessage, messages[stage]);
}

type Attempt = {
  provider: OAuthProviderId; connectionId: string | null; controller: AbortController; signal: AbortSignal;
  callback: { timeout: AbortSignal; expiresAt: number } | null;
  phase: { kind: "opening" } | { kind: "authorizing"; result: ModelAuthorization["result"] }
    | Extract<Awaited<ModelAuthorization["result"]>, { kind: "retry" }>;
};

/** Owns connection drafts and coordinates credential renewal; the adapter interprets the stored data. */
export class ModelOAuth {
  private readonly attempts = new Map<string, Attempt>();
  private readonly refreshes = new Map<string, Promise<string>>();
  constructor(private readonly root: string, private readonly shutdown: AbortSignal) {}

  async start(id: string, provider: OAuthProviderId, connectionId: string | null, previous: ModelOAuthData | undefined, owner?: AbortSignal) {
    if (this.attempts.has(id)) throw unavailable("This authorization is already in progress.");
    const controller = new AbortController();
    // Verification can expire, but a completed grant belongs to the editor until save, discard or disconnect.
    const signal = AbortSignal.any([this.shutdown, controller.signal, ...(owner ? [owner] : [])]);
    signal.throwIfAborted();
    const callback = modelOAuthProviderFlows[provider] === "callback"
      ? { timeout: AbortSignal.timeout(authorizationTimeoutMs), expiresAt: Date.now() + authorizationTimeoutMs } : null;
    const attempt: Attempt = { controller, signal, callback, provider, connectionId, phase: { kind: "opening" } };
    this.attempts.set(id, attempt);
    signal.addEventListener("abort", () => this.attempts.delete(id), { once: true });
    return this.open(id, attempt, signal => adapters[provider].start(this.root, previous, signal));
  }
  async retry(id: string) {
    const attempt = this.attempts.get(id);
    if (attempt?.phase.kind !== "retry") throw failure("attemptUnavailable", attempt?.provider);
    return this.open(id, attempt, attempt.phase.start);
  }
  private async open(id: string, attempt: Attempt, start: (signal: AbortSignal) => Promise<ModelAuthorization>):
    Promise<Exclude<ModelAuthorizationPrompt, { kind: "retry" }>> {
    const { callback, provider } = attempt;
    const signal = callback ? AbortSignal.any([attempt.signal, callback.timeout]) : attempt.signal;
    const report = (error: unknown) => callback?.timeout.aborted && error === signal.reason ? failure("timedOut", provider)
      : signal.aborted && error === signal.reason ? unavailable("Authorization was cancelled.") : error;
    attempt.phase = { kind: "opening" };
    try {
      const started = await start(signal);
      const result = started.result.catch(error => { throw report(error); });
      void result.catch(() => {});
      attempt.phase = { kind: "authorizing", result };
      return started.prompt.kind === "device" ? started.prompt : { ...started.prompt, expiresAt: callback!.expiresAt };
    } catch (error) {
      const reported = report(error);
      this.cancel(id);
      throw reported;
    }
  }
  async finish(id: string) {
    const attempt = this.attempts.get(id);
    if (attempt?.phase.kind === "retry") return "retry";
    if (attempt?.phase.kind !== "authorizing") throw failure("attemptUnavailable", attempt?.provider);
    try {
      const result = await attempt.phase.result;
      attempt.signal.throwIfAborted();
      if (result.kind === "retry") {
        attempt.phase = result;
        return "retry";
      }
      return "authorized";
    } catch (error) { this.cancel(id); throw error; }
  }
  async savedValue(id: string, provider: OAuthProviderId, connectionId: string | null) {
    const attempt = this.attempts.get(id);
    if (attempt?.phase.kind !== "authorizing" || attempt.provider !== provider || attempt.connectionId !== connectionId) throw failure("attemptUnavailable", provider);
    const result = await attempt.phase.result;
    if (result.kind !== "grant") throw failure("attemptUnavailable", provider);
    attempt.signal.throwIfAborted();
    return result.data;
  }
  cancel(id: string) { this.attempts.get(id)?.controller.abort(); }
  async access(connectionId: string, provider: OAuthProviderId, data: ModelOAuthData, commit: (next: ModelOAuthData, reauthorize?: true) => void, signal?: AbortSignal) {
    signal?.throwIfAborted();
    const key = JSON.stringify([connectionId, provider, data]);
    let pending = this.refreshes.get(key);
    if (!pending) {
      pending = (async () => {
        const grant = adapters[provider].read(data);
        if (grant.expiresAt > Date.now() + (grant.refresh ? 60_000 : 0)) return grant.accessToken;
        try {
          if (!grant.refresh) throw new OAuthReauthorization("OAuth authorization expired. Authorize again.");
          const next = await grant.refresh(AbortSignal.any([this.shutdown, AbortSignal.timeout(30_000)]));
          commit(next.data);
          return next.accessToken;
        } catch (error) {
          if (error instanceof OAuthReauthorization) commit(grant.invalidate(), true);
          throw error;
        }
      })().finally(() => { this.refreshes.delete(key); });
      this.refreshes.set(key, pending);
    }
    return signal ? new Promise<string>((resolve, reject) => {
      // Leaving one request does not cancel a token rotation needed by other requests.
      const abort = () => { cleanup(); reject(signal.reason); };
      const cleanup = () => signal.removeEventListener("abort", abort);
      pending.then(value => { cleanup(); resolve(value); }, error => { cleanup(); reject(error); });
      if (signal.aborted) abort();
      else signal.addEventListener("abort", abort, { once: true });
    }) : pending;
  }
}
