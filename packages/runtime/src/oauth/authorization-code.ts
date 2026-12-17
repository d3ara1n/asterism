import { createHash, randomBytes, randomUUID } from "node:crypto";
import { loopbackCallback } from "./callback.ts";

interface AuthorizationCodeRequest {
  endpoint: string;
  redirectPath: string;
  port?: number;
  parameters: URLSearchParams;
  signal: AbortSignal;
}

interface StartedAuthorizationCode {
  url: string;
  callback: Promise<URLSearchParams>;
  close: () => Promise<void>;
  redirectUri: string;
  state: string;
}

/** Prepare a standard public-client code request. Providers supply scopes and any extension parameters. */
export async function startAuthorizationCode(options: AuthorizationCodeRequest & { pkce?: true }): Promise<StartedAuthorizationCode & { verifier: string }>;
export async function startAuthorizationCode(options: AuthorizationCodeRequest & { pkce: false }): Promise<StartedAuthorizationCode & { verifier: undefined }>;
export async function startAuthorizationCode(options: AuthorizationCodeRequest & { pkce?: boolean }): Promise<StartedAuthorizationCode & { verifier?: string }>;
export async function startAuthorizationCode({
  endpoint, redirectPath, port = 0, parameters, pkce = true, signal,
}: AuthorizationCodeRequest & { pkce?: boolean }): Promise<StartedAuthorizationCode & { verifier?: string }> {
  const url = new URL(endpoint);
  const state = randomUUID();
  const verifier = pkce ? randomBytes(32).toString("base64url") : undefined;
  const callback = loopbackCallback({ port, path: redirectPath, state, signal });
  const redirectUri = await callback.start();
  for (const [key, value] of parameters) url.searchParams.set(key, value);
  for (const [key, value] of Object.entries({
    response_type: "code", redirect_uri: redirectUri, state,
    ...(verifier ? { code_challenge_method: "S256", code_challenge: createHash("sha256").update(verifier).digest("base64url") } : {}),
  })) url.searchParams.set(key, value);
  return { url: url.toString(), callback: callback.result, close: callback.close, redirectUri, state, verifier };
}

export function requestOAuthTokens(endpoint: string, parameters: Record<string, string>, signal: AbortSignal) {
  return fetch(endpoint, { method: "POST", body: new URLSearchParams(parameters), signal, redirect: "error" });
}
