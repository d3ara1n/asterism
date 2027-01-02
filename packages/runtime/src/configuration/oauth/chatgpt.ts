import { randomUUID, createPublicKey, verify } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { requestOAuthTokens, startAuthorizationCode } from "../../oauth/authorization-code.ts";
import { reportOAuthFailure } from "../../oauth/diagnostics.ts";
import { applicationBrand, applicationStorage } from "../../shared/application.ts";
import { chatgptOAuthMessages as messages, modelOAuthMessages } from "../../shared/model-oauth-messages.ts";
import { ConfigurationError } from "../errors.ts";
import { OAuthReauthorization, type ModelAuthorization, type ModelOAuthAdapter } from "./adapter.ts";

const issuer = "https://auth.openai.com";
const resource = "https://api.openai.com/v1";
const initialClient = "dynamic_agent_client";
const path = "/auth/callback";
const scopes = "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";
const grantSchema = z.object({
  clientId: z.string().min(1), subject: z.string().min(1),
  accessToken: z.string(), refreshToken: z.string(), expiresAt: z.number(),
});
type OAuthGrant = z.infer<typeof grantSchema>;
class AuthorizationCodeRejected extends ConfigurationError {}
const tokensSchema = z.object({ access_token: z.string().min(1), refresh_token: z.string().min(1),
  expires_in: z.number().positive(), scope: z.string().optional(), id_token: z.string().optional(), token_type: z.string() });

function oauthFailure(stage: keyof typeof messages, details: { status?: number; code?: string | null } = {}) {
  reportOAuthFailure("ChatGPT", stage, details);
  const Failure = stage === "tokenRejected" && details.code === "invalid_grant" ? AuthorizationCodeRejected : ConfigurationError;
  return new Failure("unavailable", messages[stage].defaultMessage, messages[stage]);
}

async function exchange(parameters: Record<string, string>, signal: AbortSignal) {
  const response = await requestOAuthTokens(`${issuer}/api/accounts/oauth/token`, { ...parameters, resource }, signal).catch(() => { signal.throwIfAborted(); throw oauthFailure("tokenUnreachable"); });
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

async function startChatGPT(root: string, previous: Registration | null, signal: AbortSignal, canRetry: boolean): Promise<ModelAuthorization> {
  const identifier = hostId(root), nonce = randomUUID();
  const returning = previous?.clientId;
  const query = new URLSearchParams({ client_id: returning ?? initialClient, ext_agent_host_id: identifier,
    nonce, scope: scopes, resource, ...(!returning && { agent_name_hint: applicationBrand.en }) });
  const { url, callback, redirectUri, verifier } = await startAuthorizationCode({
    endpoint: `${issuer}/api/accounts/authorize`, redirectPath: path, parameters: query, signal,
  }).catch(() => { signal.throwIfAborted(); throw oauthFailure("callbackUnavailable"); });
  return { prompt: { kind: "callback", url }, result: callback.then(async (parameters): Promise<Awaited<ModelAuthorization["result"]>> => {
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
      tokens = await exchange({ grant_type: "authorization_code", client_id: client, code, code_verifier: verifier, redirect_uri: redirectUri }, signal);
    } catch (error) {
      // The code is single-use. A fresh authorization can reuse the client already registered for this operation.
      if (canRetry && error instanceof AuthorizationCodeRejected) return {
        kind: "retry", start: nextSignal => startChatGPT(root, { clientId: client, subject: previous?.subject }, nextSignal, false),
      };
      throw error;
    }
    const subject = await verifyIdentity(tokens.id_token, client, nonce, signal);
    if (previous?.subject !== undefined && previous.subject !== subject) throw oauthFailure("accountMismatch");
    return { kind: "grant", data: tokenGrant(tokens, client, subject) };
  }) };
}

export const chatgptOAuth: ModelOAuthAdapter = {
  start(root, previous, signal) {
    const registration = previous === undefined ? null : parseGrant(previous);
    return startChatGPT(root, registration, signal, true);
  },
  read(data) {
    const grant = parseGrant(data);
    return {
      accessToken: grant.accessToken, expiresAt: grant.expiresAt,
      async refresh(signal) {
        const next = tokenGrant(await exchange({ grant_type: "refresh_token", client_id: grant.clientId,
          refresh_token: grant.refreshToken }, signal), grant.clientId, grant.subject);
        return { accessToken: next.accessToken, data: next };
      },
      invalidate: () => ({ ...grant, accessToken: "", refreshToken: "", expiresAt: 0 }),
    };
  },
};

function parseGrant(data: unknown): OAuthGrant {
  const parsed = grantSchema.safeParse(data);
  if (!parsed.success) throw new ConfigurationError("unavailable", modelOAuthMessages.savedCredentialUnreadable.defaultMessage,
    modelOAuthMessages.savedCredentialUnreadable);
  return parsed.data;
}
