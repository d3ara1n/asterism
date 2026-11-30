import { createHash, randomBytes, randomUUID } from "node:crypto";
import { loopbackCallback } from "./callback.ts";

/** Prepare a standard public-client code request. Providers supply scopes and any extension parameters. */
export async function startAuthorizationCode({
  endpoint, redirectPath, parameters, signal,
}: { endpoint: string; redirectPath: string; parameters: URLSearchParams; signal: AbortSignal }) {
  const url = new URL(endpoint);
  const state = randomUUID();
  const verifier = randomBytes(32).toString("base64url");
  const callback = loopbackCallback({ port: 0, path: redirectPath, state, signal });
  const redirectUri = await callback.start();
  for (const [key, value] of parameters) url.searchParams.set(key, value);
  for (const [key, value] of Object.entries({
    response_type: "code", redirect_uri: redirectUri, state, code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  })) url.searchParams.set(key, value);
  return { url: url.toString(), callback: callback.result, redirectUri, verifier };
}

export function requestOAuthTokens(endpoint: string, parameters: Record<string, string>, signal: AbortSignal) {
  return fetch(endpoint, { method: "POST", body: new URLSearchParams(parameters), signal, redirect: "error" });
}
