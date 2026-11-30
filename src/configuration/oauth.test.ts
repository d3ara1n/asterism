import { afterEach, expect, it, vi } from "vitest";
import { createHash, randomUUID, generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { ConfigurationService } from "./service.ts";
import { applicationStorage } from "../shared/application.ts";

const network = globalThis.fetch;
afterEach(() => vi.unstubAllGlobals());

it.each([
  { stage: "callbackDenied", callbackError: "access_denied", safeCode: "access_denied" },
  { stage: "tokenRejected", tokenError: "invalid_grant", safeCode: "invalid_grant" },
  { stage: "tokenRejected", tokenError: "sensitive-unrecognized-error" },
])("reports $stage without including sensitive provider data", async ({ stage, callbackError, tokenError, safeCode }) => {
  const root = mkdtempSync(join(tmpdir(), "asterism-model-oauth-"));
  const service = new ConfigurationService(root, undefined, { credentialProtection: {
    async protect(value) { return value; },
    async unprotect(value) { return value; },
  } });
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const fetch = vi.fn(async () => Response.json({
    error: tokenError, error_description: "sensitive-token-error-description",
  }, { status: 400 }));
  vi.stubGlobal("fetch", fetch);
  try {
    const id = randomUUID();
    const { authorizationUrl } = await service.execute({ type: "languageModelProvider.oauth.start", provider: "chatgpt", id, connectionId: null });
    await sendCallback(new URL(authorizationUrl!), {
      code: "sensitive-authorization-code", client_id: "test-client",
      ...(callbackError && { error: callbackError, error_description: "sensitive-callback-error-description" }),
    });
    if (tokenError === "invalid_grant") {
      const finish = await service.execute({ type: "languageModelProvider.oauth.finish", id });
      expect(finish.authorizationRetry).toBe(true);
      expect(fetch).toHaveBeenCalledTimes(1);
      const retry = await service.execute({ type: "languageModelProvider.oauth.retry", id });
      await sendCallback(new URL(retry.authorizationUrl!), { code: "sensitive-new-authorization-code" });
    }
    await expect(service.execute({ type: "languageModelProvider.oauth.finish", id })).rejects.toMatchObject({
      code: "unavailable", display: { id: `provider.oauth.error.${stage}` },
    });
    const exchanges = callbackError ? 0 : tokenError === "invalid_grant" ? 2 : 1;
    expect(fetch).toHaveBeenCalledTimes(exchanges);
    expect(warn).toHaveBeenCalledTimes(exchanges || 1);
    const log = warn.mock.calls.flat().join(" ");
    expect(log).toContain(`stage=${stage}`);
    if (tokenError) expect(log).toContain("status=400");
    if (safeCode) expect(log).toContain(`code=${safeCode}`);
    expect(log).not.toContain("sensitive-");
    if (tokenError === "invalid_grant") await expect(service.execute({ type: "languageModelProvider.oauth.retry", id })).rejects.toThrow();
    expect(service.current().languageModelProviders).toEqual([]);
  } finally {
    warn.mockRestore();
    service.close();
    rmSync(root, { recursive: true, force: true });
  }
});

async function sendCallback(authorization: URL, parameters: Record<string, string>) {
  const callback = new URL(authorization.searchParams.get("redirect_uri")!);
  callback.search = new URLSearchParams({ ...parameters, state: authorization.searchParams.get("state")! }).toString();
  const response = await network(callback);
  expect(response.status).toBe(200);
  await response.text();
}

it("reuses the issued registration with fresh authorization parameters, then saves and refreshes the grant", async () => {
  const root = mkdtempSync(join(tmpdir(), "asterism-model-oauth-"));
  // An opaque in-memory fixture substitutes only for OS protection; network traffic goes to the loopback listener or the mock below.
  const values = new Map<string, string>();
  const service = new ConfigurationService(root, undefined, { credentialProtection: {
    async protect(value) { const handle = randomUUID(); values.set(handle, value); return handle; },
    async unprotect(handle) { return values.get(handle)!; },
  } });
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const record = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const clientId = "issued-test-client";
  let nonce: string | null = null, refreshes = 0, retryQuery: URLSearchParams;
  const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
    const url = new URL(String(input));
    expect(url.origin).toBe("https://auth.openai.com");
    if (url.pathname.endsWith("jwks.json")) return Response.json({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "test" }] });
    const body = init?.body as URLSearchParams;
    expect(body.get("client_id")).toBe(clientId);
    if (body.get("grant_type") === "refresh_token") {
      refreshes++;
      expect(body.get("refresh_token")).toBe("initial-refresh-token");
      return Response.json({ access_token: "renewed-access-token", refresh_token: "next-refresh-token", token_type: "Bearer", expires_in: 3600 });
    }
    if (body.get("code") === "rejected-code") return Response.json({ error: "invalid_grant" }, { status: 400 });
    expect(body.get("code")).toBe("fresh-code");
    expect(body.get("redirect_uri")).toBe(retryQuery.get("redirect_uri"));
    expect(createHash("sha256").update(body.get("code_verifier")!).digest("base64url")).toBe(retryQuery.get("code_challenge"));
    const payload = `${record({ alg: "RS256", kid: "test" })}.${record({ iss: url.origin, aud: clientId, nonce, sub: "account", exp: Math.floor(Date.now() / 1000) + 600 })}`;
    return Response.json({ access_token: "initial-access-token", refresh_token: "initial-refresh-token", token_type: "Bearer", expires_in: 1,
      scope: "chatgpt.tokens.use.direct", id_token: `${payload}.${sign("RSA-SHA256", Buffer.from(payload), privateKey).toString("base64url")}` });
  });
  vi.stubGlobal("fetch", fetch);
  try {
    const start = async (id: string) => new URL((await service.execute({ type: "languageModelProvider.oauth.start", provider: "chatgpt", id, connectionId: null })).authorizationUrl!);
    const abandoned = randomUUID();
    await start(abandoned);
    await service.execute({ type: "languageModelProvider.oauth.cancel", id: abandoned });
    await expect(service.execute({ type: "languageModelProvider.oauth.finish", id: abandoned })).rejects.toThrow();
    expect(service.current().languageModelProviders).toEqual([]);

    const id = randomUUID();
    const url = await start(id);
    await sendCallback(url, { code: "rejected-code", client_id: clientId });
    expect((await service.execute({ type: "languageModelProvider.oauth.finish", id })).authorizationRetry).toBe(true);
    expect(service.current().languageModelProviders).toEqual([]);
    const retry = new URL((await service.execute({ type: "languageModelProvider.oauth.retry", id })).authorizationUrl!);
    retryQuery = retry.searchParams;
    expect(retryQuery.get("client_id")).toBe(clientId);
    expect(retryQuery.has("agent_name_hint")).toBe(false);
    expect(retryQuery.get("ext_agent_host_id")).toBe(url.searchParams.get("ext_agent_host_id"));
    for (const parameter of ["state", "nonce", "code_challenge"]) {
      expect(retryQuery.get(parameter)).not.toBe(url.searchParams.get(parameter));
    }
    nonce = retryQuery.get("nonce");
    await sendCallback(retry, { code: "fresh-code" });
    expect((await service.execute({ type: "languageModelProvider.oauth.finish", id })).authorizationRetry).toBeUndefined();
    expect(service.current().languageModelProviders).toEqual([]);
    const value = { id: "chatgpt", name: "ChatGPT", baseUrl: "http://127.0.0.1:1234/v1", protocol: "openai-responses", auth: "oauth",
      oauthProvider: "chatgpt", apiKey: "", compatibility: [], enabled: true };
    const save = (connectionId: string | null, authorization: string | null) => service.execute({ type: "languageModelProvider.save", id: connectionId, value, authorization });
    const { snapshot } = await save(null, id);
    expect(snapshot.languageModelProviders[0]).toEqual({ ...value, oauthState: "connected" });
    expect(readFileSync(join(root, applicationStorage.configurationFile), "utf8")).not.toContain("initial-refresh-token");
    const expected = { kind: "oauth", provider: "chatgpt", accessToken: "renewed-access-token" };
    expect(await Promise.all([service.executionCredential(value.id), service.executionCredential(value.id)])).toEqual([expected, expected]);
    expect(await service.executionCredential(value.id)).toEqual(expected);
    expect(refreshes).toBe(1);
    expect((await save(value.id, null)).snapshot.languageModelProviders[0]).toEqual({ ...value, oauthState: "disconnected" });
    await expect(service.executionCredential(value.id)).rejects.toThrow("credential is unavailable");
  } finally { service.close(); rmSync(root, { recursive: true, force: true }); }
});
