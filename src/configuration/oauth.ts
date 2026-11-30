import { randomUUID, randomBytes, createHash, createPublicKey, verify } from "node:crypto";
import { createServer } from "node:http";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { OAuthProviderId } from "@asterism-app/sdk/contracts";
import { applicationBrand, applicationStorage } from "../shared/application.ts";
import type { CredentialProtection } from "../shared/credential-protection.ts";
import { modelOAuthMessages as messages } from "../shared/model-oauth-messages.ts";
import { ConfigurationError } from "./errors.ts";

const issuer = "https://auth.openai.com";
const resource = "https://api.openai.com/v1";
const initialClient = "dynamic_agent_client";
const path = "/auth/callback";
const scopes = "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";
const grantSchema = z.object({
  clientId: z.string().min(1), subject: z.string().min(1),
  accessToken: z.string(), refreshToken: z.string(), expiresAt: z.number(),
});
export type OAuthGrant = z.infer<typeof grantSchema>;
const unavailable = (message: string) => new ConfigurationError("unavailable", message);
export class OAuthReauthorization extends Error {}
class AuthorizationCodeRejected extends ConfigurationError {}
const tokensSchema = z.object({ access_token: z.string().min(1), refresh_token: z.string().min(1),
  expires_in: z.number().positive(), scope: z.string().optional(), id_token: z.string().optional(), token_type: z.string() });
const safeOAuthCodes = new Set([
  "access_denied", "interaction_required", "invalid_client", "invalid_grant", "invalid_request", "invalid_scope",
  "login_required", "server_error", "temporarily_unavailable", "unauthorized_client", "unsupported_grant_type",
  "unsupported_response_type",
]);

function oauthFailure(stage: keyof typeof messages, details: { status?: number; code?: string | null } = {}) {
  const { status, code } = details;
  // Only log fixed stages, HTTP statuses, and allowlisted codes, never callback parameters or provider messages.
  console.warn(`ChatGPT OAuth failed: stage=${stage}${status === undefined ? "" : ` status=${status}`}${code && safeOAuthCodes.has(code) ? ` code=${code}` : ""}`);
  const Failure = stage === "tokenRejected" && code === "invalid_grant" ? AuthorizationCodeRejected : ConfigurationError;
  return new Failure("unavailable", messages[stage].defaultMessage, messages[stage]);
}

async function exchange(parameters: Record<string, string>, signal: AbortSignal) {
  const response = await fetch(`${issuer}/api/accounts/oauth/token`, {
    method: "POST", body: new URLSearchParams({ ...parameters, resource }), signal, redirect: "error",
  }).catch(() => { signal.throwIfAborted(); throw oauthFailure("tokenUnreachable"); });
  const body: unknown = await response.json().catch(() => { signal.throwIfAborted(); return null; });
  const status = response.status;
  if (!response.ok) {
    const error = z.object({ error: z.string() }).safeParse(body);
    if (parameters.grant_type === "refresh_token" && error.success && ["invalid_grant", "invalid_refresh_token", "token_expired",
      "refresh_token_expired", "refresh_token_invalidated", "refresh_token_reused"].includes(error.data.error)) throw new OAuthReauthorization();
    throw oauthFailure("tokenRejected", { status, code: error.data?.error });
  }
  const parsed = tokensSchema.safeParse(body);
  if (!parsed.success || parsed.data.token_type.toLowerCase() !== "bearer") throw oauthFailure("tokenInvalid", { status });
  if ((parameters.grant_type === "authorization_code" || parsed.data.scope !== undefined)
      && !parsed.data.scope?.split(/\s+/u).includes("chatgpt.tokens.use.direct")) {
    if (parameters.grant_type === "refresh_token") throw new OAuthReauthorization();
    throw oauthFailure("planNotGranted", { status });
  }
  return parsed.data;
}

async function verifyIdentity(token: string | undefined, clientId: string, nonce: string, signal: AbortSignal): Promise<string> {
  let status: number | undefined;
  try {
    const parts = token?.split(".");
    if (parts?.length !== 3) throw new Error();
    const [head, body, signature] = parts as [string, string, string];
    const json = (value: string): unknown => JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    const { kid } = z.object({ alg: z.literal("RS256"), kid: z.string() }).parse(json(head));
    const response = await fetch(`${issuer}/.well-known/jwks.json`, { signal, redirect: "error" });
    status = response.status;
    if (!response.ok) throw new Error();
    const { keys } = z.object({ keys: z.array(z.looseObject({ kid: z.string().optional(), kty: z.string() })) }).parse(await response.json());
    const jwk = keys.find(key => key.kid === kid && key.kty === "RSA");
    if (!jwk || !verify("RSA-SHA256", Buffer.from(`${head}.${body}`), createPublicKey({ key: jwk, format: "jwk" }), Buffer.from(signature, "base64url"))) throw new Error();
    const claims = z.object({ iss: z.literal(issuer), aud: z.union([z.string(), z.array(z.string())]), azp: z.string().optional(),
      nonce: z.literal(nonce), exp: z.number(), sub: z.string().min(1) }).parse(json(body));
    const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!audience.includes(clientId) || claims.exp * 1000 <= Date.now()
        || ((audience.length > 1 || claims.azp !== undefined) && claims.azp !== clientId)) throw new Error();
    return claims.sub;
  } catch { signal.throwIfAborted(); throw oauthFailure("identityUnverified", { status }); }
}

function hostId(root: string) {
  const directory = join(root, applicationStorage.credentialsDirectory);
  const file = join(directory, applicationStorage.modelOAuthHostFile);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  try { return `urn:uuid:${z.uuid().parse(readFileSync(file, "utf8"))}`; }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  const id = randomUUID();
  writeFileSync(file, id, { mode: 0o600, flag: "wx" });
  return `urn:uuid:${id}`;
}

function tokenGrant(tokens: z.infer<typeof tokensSchema>, clientId: string, subject: string): OAuthGrant {
  return { clientId, subject, accessToken: tokens.access_token, refreshToken: tokens.refresh_token, expiresAt: Date.now() + tokens.expires_in * 1000 };
}

type Registration = { clientId: string; subject?: string };
type AuthorizationResult = { kind: "grant"; grant: OAuthGrant } | { kind: "retry"; registration: Registration };

async function startChatGPT(root: string, previous: Registration | null, signal: AbortSignal, canRetry: boolean) {
  const identifier = hostId(root), state = randomUUID(), nonce = randomUUID(), verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  let resolve!: (params: URLSearchParams) => void;
  let reject!: (error: Error) => void;
  const callback = new Promise<URLSearchParams>((done, failed) => { resolve = done; reject = failed; });
  const server = createServer((request, response) => {
    let url: URL;
    try { url = new URL(request.url ?? "/", "http://127.0.0.1"); }
    catch { response.writeHead(400).end("Invalid authorization callback."); return; }
    if (request.method !== "GET" || url.pathname !== path || url.searchParams.get("state") !== state) {
      response.writeHead(400).end("Invalid authorization callback.");
      return;
    }
    response.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", Connection: "close" })
      .end("Authorization response received. Return to Asterism to see the result.\n已收到授权响应。请返回星图查看授权结果。");
    resolve(url.searchParams);
  });
  const abort = () => reject(signal.reason);
  const finish = callback.finally(() => { signal.removeEventListener("abort", abort); server.close(); });
  void finish.catch(() => {});
  try {
    await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
    signal.throwIfAborted();
    signal.addEventListener("abort", abort, { once: true });
  } catch {
    const failure = signal.aborted ? signal.reason : oauthFailure("callbackUnavailable");
    reject(failure);
    throw failure;
  }
  const address = server.address();
  if (!address || typeof address === "string") {
    const failure = oauthFailure("callbackUnavailable");
    reject(failure);
    throw failure;
  }
  const redirect = `http://127.0.0.1:${address.port}${path}`;
  const returning = previous?.clientId;
  const query = new URLSearchParams({ client_id: returning ?? initialClient, ext_agent_host_id: identifier,
    response_type: "code", redirect_uri: redirect, state, nonce, code_challenge: challenge, code_challenge_method: "S256",
    scope: scopes, resource, ...(!returning && { agent_name_hint: applicationBrand.en }) });
  return { url: `${issuer}/api/accounts/authorize?${query}`, result: finish.then(async (parameters): Promise<AuthorizationResult> => {
    signal.throwIfAborted();
    if (parameters.has("error")) {
      const code = parameters.get("error");
      throw oauthFailure(code === "access_denied" ? "callbackDenied" : "callbackRejected", { code });
    }
    const code = parameters.get("code"), issued = parameters.get("client_id");
    const client = returning ?? issued;
    if (!code || !client || client === initialClient || (returning && issued && issued !== returning)) {
      throw oauthFailure("callbackInvalid");
    }
    let tokens: Awaited<ReturnType<typeof exchange>>;
    try {
      tokens = await exchange({ grant_type: "authorization_code", client_id: client, code, code_verifier: verifier, redirect_uri: redirect }, signal);
    } catch (error) {
      // The code is single-use. A fresh authorization can reuse the client already registered for this operation.
      if (canRetry && error instanceof AuthorizationCodeRejected) return { kind: "retry", registration: { clientId: client, subject: previous?.subject } };
      throw error;
    }
    const subject = await verifyIdentity(tokens.id_token, client, nonce, signal);
    if (previous?.subject !== undefined && previous.subject !== subject) throw oauthFailure("accountMismatch");
    return { kind: "grant", grant: tokenGrant(tokens, client, subject) };
  }) };
}

const implementations = {
  chatgpt: {
    start: startChatGPT,
    async refresh(grant: OAuthGrant, signal: AbortSignal) {
      return tokenGrant(await exchange({ grant_type: "refresh_token", client_id: grant.clientId, refresh_token: grant.refreshToken }, signal), grant.clientId, grant.subject);
    },
  },
} satisfies Record<OAuthProviderId, { start: typeof startChatGPT; refresh(grant: OAuthGrant, signal: AbortSignal): Promise<OAuthGrant> }>;

type Attempt = {
  provider: OAuthProviderId; connectionId: string | null; controller: AbortController; timeout: AbortSignal;
  phase: { kind: "opening" } | { kind: "authorizing"; result: Promise<AuthorizationResult> } | { kind: "retry"; registration: Registration };
};

/** Never persists an attempt. Only a completed grant can become a saved connection value. */
export class ModelOAuth {
  private readonly attempts = new Map<string, Attempt>();
  private readonly refreshes = new Map<string, Promise<OAuthGrant>>();
  constructor(private readonly root: string, private readonly protection: CredentialProtection | undefined, private readonly shutdown: AbortSignal) {}

  async start(id: string, provider: OAuthProviderId, connectionId: string | null, previous: string | undefined) {
    if (!this.protection) throw unavailable("Protected credential storage is unavailable.");
    if (this.attempts.has(id)) throw unavailable("This authorization is already in progress.");
    const timeout = AbortSignal.timeout(5 * 60_000);
    const attempt: Attempt = { controller: new AbortController(), timeout, provider, connectionId, phase: { kind: "opening" } };
    this.attempts.set(id, attempt);
    // Release an abandoned attempt even if the editor disappears without cancelling it.
    timeout.addEventListener("abort", () => this.cancel(id), { once: true });
    return this.open(id, attempt, previous ? this.read(previous) : null, true);
  }
  async retry(id: string) {
    const attempt = this.attempts.get(id);
    if (attempt?.phase.kind !== "retry") throw oauthFailure("attemptUnavailable");
    return this.open(id, attempt, attempt.phase.registration, false);
  }
  private async open(id: string, attempt: Attempt, previous: Registration | null | Promise<Registration>, canRetry: boolean) {
    const { controller, timeout, provider } = attempt;
    const signal = AbortSignal.any([this.shutdown, controller.signal, timeout]);
    const failure = (error: unknown) => timeout.aborted && error === signal.reason ? oauthFailure("timedOut")
      : signal.aborted && error === signal.reason ? unavailable("Authorization was cancelled.") : error;
    attempt.phase = { kind: "opening" };
    try {
      const started = await implementations[provider].start(this.root, await previous, signal, canRetry);
      const result = started.result.catch(error => { throw failure(error); });
      void result.catch(() => {});
      attempt.phase = { kind: "authorizing", result };
      return started.url;
    } catch (error) {
      const reported = failure(error);
      this.cancel(id);
      throw reported;
    }
  }
  async finish(id: string) {
    const attempt = this.attempts.get(id);
    if (attempt?.phase.kind === "retry") return "retry";
    if (attempt?.phase.kind !== "authorizing") throw oauthFailure("attemptUnavailable");
    try {
      const result = await attempt.phase.result;
      attempt.controller.signal.throwIfAborted();
      if (result.kind === "retry") {
        attempt.phase = result;
        return "retry";
      }
      return "authorized";
    } catch (error) { this.cancel(id); throw error; }
  }
  async savedValue(id: string, provider: OAuthProviderId, connectionId: string | null) {
    const attempt = this.attempts.get(id);
    if (attempt?.phase.kind !== "authorizing" || attempt.provider !== provider || attempt.connectionId !== connectionId) throw oauthFailure("attemptUnavailable");
    const result = await attempt.phase.result;
    if (result.kind !== "grant") throw oauthFailure("attemptUnavailable");
    const grant = await this.protect(result.grant);
    attempt.controller.signal.throwIfAborted();
    return grant;
  }
  cancel(id: string) { this.attempts.get(id)?.controller.abort(); this.attempts.delete(id); }
  private async read(value: string) {
    if (!this.protection) throw unavailable("Protected credential storage is unavailable.");
    try { return grantSchema.parse(JSON.parse(await this.protection.unprotect(value))); }
    catch { throw unavailable("The saved OAuth credential could not be read."); }
  }
  private protect(value: OAuthGrant) { return this.protection!.protect(JSON.stringify(value)); }
  async access(provider: OAuthProviderId, value: string, commit: (next: string, invalid?: true) => void, signal?: AbortSignal) {
    signal?.throwIfAborted();
    let pending = this.refreshes.get(value);
    if (!pending) {
      pending = (async () => {
        const grant = await this.read(value);
        if (grant.expiresAt > Date.now() + 60_000) return grant;
        try {
          const next = await implementations[provider].refresh(grant, AbortSignal.any([this.shutdown, AbortSignal.timeout(30_000)]));
          commit(await this.protect(next));
          return next;
        } catch (error) {
          if (error instanceof OAuthReauthorization) {
            commit(await this.protect({ ...grant, accessToken: "", refreshToken: "", expiresAt: 0 }), true);
          }
          throw error;
        }
      })().finally(() => { this.refreshes.delete(value); });
      this.refreshes.set(value, pending);
    }
    const updated = signal ? await new Promise<OAuthGrant>((resolve, reject) => {
      // Leaving one request does not cancel a token rotation needed by other requests.
      const abort = () => { cleanup(); reject(signal.reason); };
      const cleanup = () => signal.removeEventListener("abort", abort);
      pending.then(value => { cleanup(); resolve(value); }, error => { cleanup(); reject(error); });
      if (signal.aborted) abort();
      else signal.addEventListener("abort", abort, { once: true });
    }) : await pending;
    return updated.accessToken;
  }
}
