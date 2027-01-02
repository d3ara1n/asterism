import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { requestOAuthTokens } from "../../oauth/authorization-code.ts";
import { reportOAuthFailure } from "../../oauth/diagnostics.ts";
import { applicationSlug } from "../../shared/application.ts";
import { modelOAuthMessages, xaiOAuthMessages as messages } from "../../shared/model-oauth-messages.ts";
import { ConfigurationError } from "../errors.ts";
import { OAuthReauthorization, type ModelAuthorization, type ModelOAuthAdapter } from "./adapter.ts";

const clientId = "b1a00492-073a-47ea-816f-4c329264a828";
const scope = "openid profile email offline_access grok-cli:access api:access";
const verificationUrl = z.url({ protocol: /^https$/ });
const deviceSchema = z.object({
  device_code: z.string().min(1), user_code: z.string().min(1),
  verification_uri: verificationUrl, verification_uri_complete: verificationUrl.optional(),
  expires_in: z.number().positive(), interval: z.number().nonnegative().optional(),
});
const tokensSchema = z.object({
  access_token: z.string().min(1), refresh_token: z.string().min(1).optional(),
  expires_in: z.number().positive(), token_type: z.string().optional(),
});
const grantSchema = z.object({ accessToken: z.string(), refreshToken: z.string(), expiresAt: z.number() });
const errorSchema = z.object({ error: z.string() });

function failure(stage: keyof typeof messages, status?: number, code?: string) {
  reportOAuthFailure("xAI", stage, { status, code });
  return new ConfigurationError("unavailable", messages[stage].defaultMessage, messages[stage]);
}

async function post(path: "device/code" | "token", fields: Record<string, string>, signal: AbortSignal) {
  const response = await requestOAuthTokens(`https://auth.x.ai/oauth2/${path}`, { client_id: clientId, ...fields }, signal)
    .catch(() => { signal.throwIfAborted(); throw failure("unreachable"); });
  const body: unknown = await response.json().catch(() => { signal.throwIfAborted(); throw failure("invalid", response.status); });
  return { ok: response.ok, status: response.status, body, code: response.ok ? undefined : errorSchema.safeParse(body).data?.error };
}

function tokenGrant({ body, status }: Awaited<ReturnType<typeof post>>, previousRefresh?: string) {
  const tokens = tokensSchema.safeParse(body).data;
  const refreshToken = tokens?.refresh_token ?? previousRefresh;
  if (!tokens || !refreshToken || (tokens.token_type !== undefined && tokens.token_type.toLowerCase() !== "bearer"))
    throw failure("invalid", status);
  return { accessToken: tokens.access_token, refreshToken, expiresAt: Date.now() + tokens.expires_in * 1000 };
}

async function poll(device: z.infer<typeof deviceSchema>, expiresAt: number, attempt: AbortSignal): ModelAuthorization["result"] {
  const remainingMs = Math.max(1, expiresAt - Date.now());
  const signal = AbortSignal.any([attempt, AbortSignal.timeout(remainingMs)]);
  // RFC 8628: wait before each poll and keep the longer interval after slow_down.
  let interval = device.interval || 5;
  try {
    for (;;) {
      await delay(interval * 1000, undefined, { signal });
      const reply = await post("token", {
        grant_type: "urn:ietf:params:oauth:grant-type:device_code", device_code: device.device_code,
      }, signal);
      if (reply.ok) return { kind: "grant", data: tokenGrant(reply) };
      switch (reply.code) {
        case "authorization_pending": break;
        case "slow_down": interval += 5; break;
        case "authorization_denied":
        case "access_denied": throw failure("denied", reply.status, reply.code);
        case "expired_token": throw failure("expired", reply.status, reply.code);
        default: throw failure("rejected", reply.status, reply.code);
      }
    }
  } catch (error) {
    attempt.throwIfAborted();
    if (signal.aborted) throw failure("expired");
    throw error;
  }
}

export const xaiOAuth: ModelOAuthAdapter = {
  async start(_root, _previous, signal) {
    const timeout = AbortSignal.timeout(30_000);
    const reply = await post("device/code", { scope, referrer: applicationSlug }, AbortSignal.any([signal, timeout]))
      .catch(error => {
        if (error !== timeout.reason) throw error;
        const message = modelOAuthMessages.timedOut;
        throw new ConfigurationError("unavailable", message.defaultMessage, message);
      });
    if (!reply.ok) throw failure("rejected", reply.status, reply.code);
    const device = deviceSchema.safeParse(reply.body).data;
    if (!device) throw failure("invalid", reply.status);
    const expiresAt = Date.now() + device.expires_in * 1000;
    return {
      prompt: { kind: "device", url: device.verification_uri_complete ?? device.verification_uri,
        userCode: device.user_code, verificationUrl: device.verification_uri, expiresAt },
      result: poll(device, expiresAt, signal),
    };
  },
  read(data) {
    const grant = grantSchema.safeParse(data).data;
    if (!grant) {
      const message = modelOAuthMessages.savedCredentialUnreadable;
      throw new ConfigurationError("unavailable", message.defaultMessage, message);
    }
    return {
      accessToken: grant.accessToken, expiresAt: grant.expiresAt,
      async refresh(signal) {
        const reply = await post("token", { grant_type: "refresh_token", refresh_token: grant.refreshToken }, signal);
        if (reply.code === "invalid_grant") throw new OAuthReauthorization("xAI authorization expired. Authorize again.");
        if (!reply.ok) throw failure("rejected", reply.status, reply.code);
        const next = tokenGrant(reply, grant.refreshToken);
        return { accessToken: next.accessToken, data: next };
      },
      invalidate: () => ({ accessToken: "", refreshToken: "", expiresAt: 0 }),
    };
  },
};
