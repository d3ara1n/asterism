import { afterEach, expect, it, vi } from "vitest";
import { createHash, randomUUID, generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { ConfigurationService } from "./service.ts";
import { ModelOAuth } from "./oauth.ts";
import { applicationStorage } from "../shared/application.ts";

const network = globalThis.fetch;
afterEach(() => vi.unstubAllGlobals());

it.each([
  { stage: "callbackDenied", callbackError: "access_denied", safeCode: "access_denied" },
  { stage: "tokenRejected", tokenError: "invalid_grant", safeCode: "invalid_grant" },
  { stage: "tokenRejected", tokenError: "sensitive-unrecognized-error" },
])("reports $stage without including sensitive provider data", async ({ stage, callbackError, tokenError, safeCode }) => {
  const root = mkdtempSync(join(tmpdir(), "asterism-model-oauth-"));
  const service = new ConfigurationService(root);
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

it.each(["inference-api", "profile"])("connects Hugging Face only when authorized for inference (granted: %s)", async scope => {
  const root = mkdtempSync(join(tmpdir(), "asterism-model-oauth-"));
  const service = new ConfigurationService(root);
  const id = randomUUID();
  const value = { id: "huggingface", name: "Hugging Face", baseUrl: "https://router.huggingface.co/v1", protocol: "openai-responses",
    auth: "api_key", oauthProvider: "huggingface", fixedFields: ["baseUrl", "oauthProvider"], apiKey: "hf-test-key", transport: "http", compaction: "summary", compatibility: [], enabled: true };
  const save = (auth: "api_key" | "oauth", authorization?: string) => service.execute({
    type: "languageModelProvider.save", id: value.id, value: { ...value, auth }, authorization,
  });
  try {
    await service.execute({ type: "languageModelProvider.save", id: null, value });
    await expect(save("oauth")).rejects.toMatchObject({ code: "invalid_request" });
    const { authorizationUrl } = await service.execute({
      type: "languageModelProvider.oauth.start", provider: "huggingface", id, connectionId: value.id,
    });
    const url = new URL(authorizationUrl!);
    expect(`${url.origin}${url.pathname}`).toBe("https://huggingface.co/oauth/authorize");
    expect(url.searchParams.get("scope")).toBe("inference-api");
    const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
      expect(input).toBe("https://huggingface.co/oauth/token");
      const body = init?.body as URLSearchParams;
      expect(body.get("grant_type")).toBe("authorization_code");
      expect(body.get("code")).toBe("hf-test-code");
      expect(body.get("redirect_uri")).toBe(url.searchParams.get("redirect_uri"));
      expect(createHash("sha256").update(body.get("code_verifier")!).digest("base64url")).toBe(url.searchParams.get("code_challenge"));
      expect(body.has("client_secret")).toBe(false);
      return Response.json({ access_token: "hf-test-access", token_type: "Bearer", expires_in: 3600, scope });
    });
    vi.stubGlobal("fetch", fetch);
    await sendCallback(url, { code: "hf-test-code" });
    const finished = service.execute({ type: "languageModelProvider.oauth.finish", id });
    if (scope !== "inference-api") {
      await expect(finished).rejects.toMatchObject({ display: { id: "provider.oauth.huggingface.inferenceNotGranted" } });
      await expect(service.executionCredential(value.id)).resolves.toEqual({ kind: "api_key", key: "hf-test-key" });
      return;
    }
    await finished;
    await save("oauth", id);
    await expect(service.executionCredential(value.id)).resolves.toEqual({
      kind: "oauth", provider: "huggingface", accessToken: "hf-test-access",
    });
    await save("api_key");
    await expect(service.executionCredential(value.id)).resolves.toEqual({ kind: "api_key", key: "hf-test-key" });
    await expect(save("oauth")).rejects.toMatchObject({ code: "invalid_request" });
    expect(readFileSync(join(root, applicationStorage.configurationFile), "utf8")).not.toContain("hf-test-access");
  } finally { service.close(); rmSync(root, { recursive: true, force: true }); }
});

it("keeps the xAI device credential out of the browser prompt and cancels a pending grant", async () => {
  const oauth = new ModelOAuth("", new AbortController().signal);
  const id = randomUUID();
  vi.stubGlobal("fetch", async () => Response.json({
    verification_uri: "https://auth.example.test/device", verification_uri_complete: "https://auth.example.test/device?code=ABCD",
    user_code: "ABCD", device_code: "private-polling-credential", expires_in: 600,
  }));
  try {
    const before = Date.now();
    const prompt = await oauth.start(id, "xai", null, undefined);
    const after = Date.now();
    expect(prompt).toMatchObject({
      authorizationUrl: "https://auth.example.test/device?code=ABCD",
      authorizationVerificationUrl: "https://auth.example.test/device",
      authorizationUserCode: "ABCD",
    });
    expect(prompt.authorizationExpiresAt).toBeGreaterThanOrEqual(before + 600_000);
    expect(prompt.authorizationExpiresAt).toBeLessThanOrEqual(after + 600_000);
    expect(JSON.stringify(prompt)).not.toContain("private-polling-credential");
    const result = oauth.finish(id);
    oauth.cancel(id);
    await expect(result).rejects.toThrow(/cancelled/);
  } finally { oauth.cancel(id); }
});

it("retains an unrotated xAI refresh token, replaces it on rotation and clears a revoked grant", async () => {
  const oauth = new ModelOAuth("", new AbortController().signal);
  const commit = vi.fn();
  const transport = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ access_token: "first", expires_in: 3600 }))
    .mockResolvedValueOnce(Response.json({ access_token: "second", refresh_token: "rotated", expires_in: 3600 }))
    .mockResolvedValueOnce(Response.json({ error: "invalid_grant" }, { status: 400 }));
  vi.stubGlobal("fetch", transport);
  const renew = (refreshToken: string) => oauth.access("grok", "xai", { accessToken: "expired", refreshToken, expiresAt: 0 }, commit);
  await renew("original");
  expect(commit).toHaveBeenLastCalledWith(expect.objectContaining({ accessToken: "first", refreshToken: "original" }));
  await renew("original");
  expect(commit).toHaveBeenLastCalledWith(expect.objectContaining({ accessToken: "second", refreshToken: "rotated" }));
  await expect(renew("rotated")).rejects.toThrow(/authorize again/i);
  expect(commit).toHaveBeenLastCalledWith({ accessToken: "", refreshToken: "", expiresAt: 0 }, true);
});

it("marks an expired Hugging Face grant without a refresh token for reauthorization instead of exchanging it", async () => {
  const oauth = new ModelOAuth("", new AbortController().signal);
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const commit = vi.fn();
  await expect(oauth.access("huggingface", "huggingface", { accessToken: "expired", expiresAt: 0 }, commit)).rejects.toThrow(/authorize again/i);
  expect(fetch).not.toHaveBeenCalled();
  expect(commit).toHaveBeenCalledWith({ accessToken: "", expiresAt: 0 }, true);
});

it("reuses the issued registration with fresh authorization parameters, then saves and refreshes the grant", async () => {
  const root = mkdtempSync(join(tmpdir(), "asterism-model-oauth-"));
  let service = new ConfigurationService(root);
  const configuration = () => JSON.parse(readFileSync(join(root, applicationStorage.configurationFile), "utf8"));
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
    expect(configuration().languageModelProviders).toEqual([]);
    const value = { id: "chatgpt", name: "ChatGPT", baseUrl: "http://127.0.0.1:1234/v1", protocol: "openai-responses", auth: "oauth",
      oauthProvider: "chatgpt", apiKey: "", transport: "http", compaction: "summary", compatibility: [], enabled: true };
    const save = (connectionId: string | null, authorization: string | null) => service.execute({ type: "languageModelProvider.save", id: connectionId, value, authorization });
    const { snapshot } = await save(null, id);
    expect(snapshot.languageModelProviders[0]).toEqual({ ...value, oauthState: "connected" });
    expect(configuration().languageModelProviders[0]).toMatchObject({
      id: value.id, oauthCredential: { data: { clientId, accessToken: "initial-access-token", refreshToken: "initial-refresh-token" } },
    });
    expect(service.languageModelProviders()[0]).not.toHaveProperty("oauthCredential");
    const expected = { kind: "oauth", provider: "chatgpt", accessToken: "renewed-access-token" };
    expect(await Promise.all([service.executionCredential(value.id), service.executionCredential(value.id)])).toEqual([expected, expected]);
    service.close();
    service = new ConfigurationService(root);
    expect(await service.executionCredential(value.id)).toEqual(expected);
    expect(refreshes).toBe(1);
    expect((await save(value.id, null)).snapshot.languageModelProviders[0]).toEqual({ ...value, oauthState: "disconnected" });
    expect(configuration().languageModelProviders[0]).not.toHaveProperty("oauthCredential");
    await expect(service.executionCredential(value.id)).rejects.toThrow("credential is unavailable");
  } finally { service.close(); rmSync(root, { recursive: true, force: true }); }
});
