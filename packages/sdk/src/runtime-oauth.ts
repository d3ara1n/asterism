/** Options for starting a single-use local loopback OAuth callback listener. */
export interface OAuthCallbackOptions {
  /** Callback URL path; must begin with "/" and omit query or fragment components. Defaults to "/oauth/callback". */
  path?: string;
  /** Local loopback port; 0 (default) requests an ephemeral OS-assigned port. */
  port?: number;
  /** Expected OAuth state parameter; generated randomly when omitted. */
  state?: string;
  /** Maximum time to wait for the callback in milliseconds; defaults to the host timeout (5 minutes), or null for no timeout. */
  timeoutMs?: number | null;
  signal?: AbortSignal;
}

/** Active local loopback listener awaiting a single validated OAuth browser return. */
export interface OAuthCallbackHandle {
  readonly redirectUri: string;
  readonly state: string;
  /** Resolves once with the callback query parameters when a matching GET request arrives; rejects on cancellation, timeout, or close. */
  readonly result: Promise<URLSearchParams>;
  close(): Promise<void>;
}

/** Options for preparing an OAuth 2.0 authorization-code browser redirect backed by a host loopback callback. */
export interface OAuthAuthorizationCodeOptions extends Omit<OAuthCallbackOptions, "state"> {
  /** Authorization endpoint URL (http or https). */
  endpoint: string;
  /** Provider-specific query parameters (for example, client_id and scope). Standard OAuth parameters are set by the host. */
  parameters?: URLSearchParams | Readonly<Record<string, string>>;
  /** Generate an S256 PKCE verifier and challenge (default true). */
  pkce?: boolean;
}

/** Prepared OAuth 2.0 authorization-code request bound to an active loopback callback listener. */
export interface OAuthAuthorizationCodeHandle extends OAuthCallbackHandle {
  /** Complete authorization URL to open in the user's browser. */
  readonly url: string;
  /** PKCE S256 code verifier when `pkce` is enabled. */
  readonly verifier?: string;
}

/** Host-managed loopback OAuth callback primitives; plugins own token exchange, credential storage, and refresh behavior. */
export interface OAuthServices {
  listenCallback(options?: OAuthCallbackOptions): Promise<OAuthCallbackHandle>;
  startAuthorizationCode(options: OAuthAuthorizationCodeOptions): Promise<OAuthAuthorizationCodeHandle>;
}
