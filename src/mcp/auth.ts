import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { OAuthClientProvider, OAuthDiscoveryState, StoredOAuthTokens, StoredOAuthClientInformation } from "@modelcontextprotocol/client";
import { authorizationTimeoutMs, loopbackCallback } from "../oauth/callback.ts";
import type { McpAuthorizations } from "./environment.ts";

const savedSchema = z.object({
  token: z.looseObject({ access_token: z.string(), token_type: z.string() }).optional(),
  client: z.looseObject({ client_id: z.string() }).optional(),
  port: z.number().int().min(1).max(65_535).optional(),
});

/** Selects an available local port; determines the callback address before client registration, then persists it for reuse. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      probe.close(() => typeof address === "object" && address ? resolve(address.port) : reject(new Error("No local port is available.")));
    });
  });
}

export interface AuthorizationRequest {
  url: string;
  callback: Promise<URLSearchParams>;
  expiresAt: number | null;
  start(): Promise<void>;
}

/**
 * OAuth provider for one connection transition. Persistent state (client registration, tokens, and callback port) is saved in host configuration;
 * the PKCE verifier, discovery, and state belong to this authorization attempt. Settings starts the callback listener before opening the browser.
 * The connection transition owns authorization; replacing a transport does not close the listener.
 * Once interactive is disabled, expired tokens no longer trigger browser authorization; the caller closes the connection and authorizes again on the next connection.
 */
export class McpOAuth implements OAuthClientProvider {
  private callback?: ReturnType<typeof loopbackCallback>;
  private verifier = "";
  private readonly nonce = randomUUID();
  private discovery?: OAuthDiscoveryState;
  private token?: StoredOAuthTokens;
  private client?: StoredOAuthClientInformation;
  private port = 0;
  private pending?: AuthorizationRequest;
  interactive = true;
  constructor(private readonly authorizations: McpAuthorizations, private readonly serverId: string, private readonly signal: AbortSignal) {}

  async load(): Promise<void> {
    const raw = this.authorizations.get(this.serverId);
    if (raw) {
      const saved = savedSchema.safeParse(raw);
      if (!saved.success) throw new Error("Saved MCP authorization is invalid. Reset authorization in MCP settings.");
      this.token = saved.data.token as StoredOAuthTokens | undefined;
      this.client = saved.data.client as StoredOAuthClientInformation | undefined;
      this.port = saved.data.port ?? 0;
    }
    if (!this.port) this.port = await freePort();
    this.signal.throwIfAborted();
  }
  /** Authorization request delivered by redirectToAuthorization; cleared after each read, with the next connection round reevaluating whether authorization is needed. */
  takeAuthorization(): AuthorizationRequest | undefined { const request = this.pending; this.pending = undefined; return request; }

  get redirectUrl() { return `http://127.0.0.1:${this.port}/callback`; }
  get clientMetadata() {
    return { client_name: "Asterism", redirect_uris: [this.redirectUrl], grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"], token_endpoint_auth_method: "none", application_type: "native" as const };
  }
  state() { return this.nonce; }
  clientInformation() { return this.client; }
  async saveClientInformation(value: StoredOAuthClientInformation) { this.client = value; await this.save(); }
  tokens() { return this.token; }
  async saveTokens(value: StoredOAuthTokens) { this.token = value; await this.save(); }
  saveCodeVerifier(value: string) { this.verifier = value; }
  codeVerifier() { return this.verifier; }
  saveDiscoveryState(value: OAuthDiscoveryState) { this.discovery = value; }
  discoveryState() { return this.discovery; }
  async invalidateCredentials(scope: "all" | "client" | "tokens" | "verifier" | "discovery") {
    if (scope === "all" || scope === "tokens") this.token = undefined;
    if (scope === "all" || scope === "client") this.client = undefined;
    if (scope === "all" || scope === "verifier") this.verifier = "";
    if (scope === "all" || scope === "discovery") this.discovery = undefined;
    await this.save();
  }
  private async save() {
    this.authorizations.set(this.serverId, { ...this.token && { token: this.token }, ...this.client && { client: this.client }, port: this.port });
  }

  async redirectToAuthorization(url: URL): Promise<void> {
    if (!this.interactive) throw new Error("MCP authorization expired. The next connection starts a new authorization.");
    await this.close();
    this.signal.throwIfAborted();
    const callback = loopbackCallback({ port: this.port, path: "/callback", state: this.nonce, signal: this.signal });
    this.callback = callback;
    let timer: ReturnType<typeof setTimeout> | undefined, starting: Promise<void> | undefined;
    const callbackFailure = (error: unknown) => (error as NodeJS.ErrnoException | undefined)?.code === "EADDRINUSE"
      ? new Error(`OAuth callback port ${this.port} is in use. Reset authorization in MCP settings to choose another port.`) : error;
    const result = callback.result.catch(error => { throw callbackFailure(error); });
    void result.finally(() => clearTimeout(timer)).catch(() => {});
    const authorization: AuthorizationRequest = {
      url: url.toString(), callback: result, expiresAt: null,
      start: () => starting ??= (async () => {
        await callback.start();
        this.signal.throwIfAborted();
        authorization.expiresAt = Date.now() + authorizationTimeoutMs;
        timer = setTimeout(() => { void callback.close(new Error("MCP authorization timed out. Start authorization again in MCP settings.")); }, authorizationTimeoutMs);
      })().catch(async error => { await callback.close(error); throw callbackFailure(error); }),
    };
    this.pending = authorization;
  }
  async close(): Promise<void> {
    this.pending = undefined;
    await this.callback?.close(new Error("MCP authorization was cancelled."));
  }
}
