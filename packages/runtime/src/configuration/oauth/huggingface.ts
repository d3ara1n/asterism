import { z } from "zod";
import { requestOAuthTokens, startAuthorizationCode } from "../../oauth/authorization-code.ts";
import { reportOAuthFailure } from "../../oauth/diagnostics.ts";
import { huggingFaceOAuthMessages as messages, modelOAuthMessages } from "../../shared/model-oauth-messages.ts";
import { ConfigurationError } from "../errors.ts";
import { OAuthReauthorization, type ModelAuthorization, type ModelOAuthAdapter } from "./adapter.ts";

const issuer = "https://huggingface.co";
// Native public client; uses PKCE rather than an embedded secret.
const clientId = "ce82d02a-46b8-4c91-b642-b5d6c7863c60";
const inferenceScope = "inference-api";
const tokensSchema = z.object({
  access_token: z.string().min(1), token_type: z.string(), expires_in: z.number().positive(),
  refresh_token: z.string().min(1).optional(), scope: z.string().optional(),
});
const grantSchema = z.object({
  accessToken: z.string(), expiresAt: z.number(), refreshToken: z.string().min(1).optional(),
});
const errorSchema = z.object({ error: z.string() });

function failure(stage: keyof typeof messages, details: { status?: number; code?: string | null } = {}) {
  reportOAuthFailure("Hugging Face", stage, details);
  return new ConfigurationError("unavailable", messages[stage].defaultMessage, messages[stage]);
}

async function exchange(parameters: Record<string, string>, signal: AbortSignal, previousRefresh?: string) {
  const response = await requestOAuthTokens(`${issuer}/oauth/token`, { ...parameters, client_id: clientId }, signal)
    .catch(() => { signal.throwIfAborted(); throw failure("tokenUnreachable"); });
  const body: unknown = await response.json().catch(() => { signal.throwIfAborted(); return null; });
  const status = response.status;
  if (!response.ok) {
    const code = errorSchema.safeParse(body).data?.error;
    if (previousRefresh && code === "invalid_grant") throw new OAuthReauthorization(messages.expired.defaultMessage);
    throw failure("tokenRejected", { status, code });
  }
  const parsed = tokensSchema.safeParse(body);
  if (!parsed.success || parsed.data.token_type.toLowerCase() !== "bearer") throw failure("tokenInvalid", { status });
  const token = parsed.data;
  if (token.scope !== undefined && !token.scope.split(/\s+/u).includes(inferenceScope)) {
    if (previousRefresh) throw new OAuthReauthorization(messages.inferenceNotGranted.defaultMessage);
    throw failure("inferenceNotGranted", { status });
  }
  const refreshToken = token.refresh_token ?? previousRefresh;
  return {
    accessToken: token.access_token, expiresAt: Date.now() + token.expires_in * 1000,
    ...(refreshToken && { refreshToken }),
  };
}

export const huggingFaceOAuth: ModelOAuthAdapter = {
  async start(_root, _previous, signal) {
    const { url, callback, redirectUri, verifier } = await startAuthorizationCode({
      endpoint: `${issuer}/oauth/authorize`, redirectPath: "/auth/callback", signal,
      parameters: new URLSearchParams({ client_id: clientId, scope: inferenceScope }),
    }).catch(() => { signal.throwIfAborted(); throw failure("callbackUnavailable"); });
    return { prompt: { kind: "callback", url }, result: callback.then(async (parameters): Promise<Awaited<ModelAuthorization["result"]>> => {
      signal.throwIfAborted();
      if (parameters.has("error")) {
        const code = parameters.get("error");
        throw failure(code === "access_denied" ? "callbackDenied" : "callbackRejected", { code });
      }
      const code = parameters.get("code");
      if (!code) throw failure("callbackInvalid");
      return { kind: "grant", data: await exchange({
        grant_type: "authorization_code", code, redirect_uri: redirectUri, code_verifier: verifier,
      }, signal) };
    }) };
  },
  read(data) {
    const parsed = grantSchema.safeParse(data);
    if (!parsed.success) {
      const message = modelOAuthMessages.savedCredentialUnreadable;
      throw new ConfigurationError("unavailable", message.defaultMessage, message);
    }
    const grant = parsed.data;
    return {
      accessToken: grant.accessToken, expiresAt: grant.expiresAt,
      ...(grant.refreshToken && { refresh: renew(grant.refreshToken) }),
      invalidate: () => ({ accessToken: "", expiresAt: 0 }),
    };
  },
};

function renew(refreshToken: string) {
  return async (signal: AbortSignal) => {
    const next = await exchange({ grant_type: "refresh_token", refresh_token: refreshToken }, signal, refreshToken);
    return { accessToken: next.accessToken, data: next };
  };
}
