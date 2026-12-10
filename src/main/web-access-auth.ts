import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { applicationBrand } from "../shared/application.ts";
import type { WebServerAuthState, WebServerSession } from "../shared/web-server.ts";

export const webAuthCookieName = "asterism_web_session";
export const webAuthPagePath = "/_asterism/auth";
export const webAuthLoginPath = "/_asterism/auth/login";
export const webAuthLogoutPath = "/_asterism/auth/logout";
export const webAuthStatusPath = "/_asterism/auth/status";

export const webSessionTtlMs = 90 * 24 * 60 * 60 * 1000;
const webSessionTouchIntervalMs = 60 * 1000;
const maxStoredSessions = 50;

const scryptParams = { N: 16384, r: 8, p: 1 } as const;
const scryptKeyLength = 32;

export interface StoredWebSession {
  readonly id: string;
  readonly secretHash: string;
  readonly label: string;
  readonly createdAt: string;
  readonly lastSeenAt: string;
}

export interface StoredWebServerAuth {
  readonly passwordHash: string | null;
  readonly passwordUpdatedAt: string | null;
  readonly sessions: readonly StoredWebSession[];
}

export const emptyStoredWebServerAuth: StoredWebServerAuth = {
  passwordHash: null,
  passwordUpdatedAt: null,
  sessions: [],
};

export interface AuthenticatedWebSession {
  readonly id: string;
  readonly label: string;
  readonly createdAt: string;
  readonly lastSeenAt: string;
}

export interface RateLimitStatus {
  readonly limited: boolean;
  readonly retryAfterSeconds: number;
}

export interface WebAccessAuthController {
  isEnabled(): boolean;
  verifyPassword(password: string): boolean;
  authenticateCookie(cookieHeader: string | undefined): AuthenticatedWebSession | null;
  createSession(userAgent: string | undefined): { session: AuthenticatedWebSession; token: string };
  touchSession(sessionId: string): void;
  revokeSession(sessionId: string): boolean;
  checkLoginRateLimit(clientKey: string): RateLimitStatus;
  recordLoginFailure(clientKey: string): RateLimitStatus;
  clearLoginFailures(clientKey: string): void;
}

export function hashWebPassword(password: string): string {
  const salt = randomBytes(16);
  const derived = scryptSync(password, salt, scryptKeyLength, scryptParams);
  return `scrypt:${scryptParams.N}:${scryptParams.r}:${scryptParams.p}:${salt.toString("hex")}:${derived.toString("hex")}`;
}

export function verifyWebPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p) || N <= 0 || r <= 0 || p <= 0) return false;
  const salt = Buffer.from(parts[4]!, "hex");
  const expected = Buffer.from(parts[5]!, "hex");
  if (salt.length === 0 || expected.length === 0) return false;
  try {
    const actual = scryptSync(password, salt, expected.length, { N, r, p });
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function hashSessionSecret(secret: string): string {
  return createHash("sha256").update(secret, "utf8").digest("hex");
}

function constantTimeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0 || a.length % 2 !== 0) return false;
  const bufA = Buffer.from(a, "hex");
  const bufB = Buffer.from(b, "hex");
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

export function parseCookieHeader(header: string | undefined): Map<string, string> {
  const cookies = new Map<string, string>();
  if (!header) return cookies;
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator <= 0) continue;
    const name = part.slice(0, separator).trim();
    if (!name || cookies.has(name)) continue;
    const rawValue = part.slice(separator + 1).trim();
    const unquoted = rawValue.startsWith("\"") && rawValue.endsWith("\"") && rawValue.length >= 2
      ? rawValue.slice(1, -1)
      : rawValue;
    cookies.set(name, unquoted);
  }
  return cookies;
}

export function formatSessionCookie(token: string, secure: boolean): string {
  const maxAge = Math.floor(webSessionTtlMs / 1000);
  const parts = [`${webAuthCookieName}=${token}`, "HttpOnly", "SameSite=Strict", "Path=/", `Max-Age=${maxAge}`];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function formatClearSessionCookie(secure: boolean): string {
  const parts = [`${webAuthCookieName}=`, "HttpOnly", "SameSite=Strict", "Path=/", "Max-Age=0"];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function isHttpsRequest(req: IncomingMessage): boolean {
  if ((req.socket as { encrypted?: boolean } | null)?.encrypted === true) return true;
  const forwarded = req.headers["x-forwarded-proto"];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  if (!raw) return false;
  return raw.split(",")[0]?.trim().toLowerCase() === "https";
}

function normalizeAuthority(authority: string, protocol: "http:" | "https:"): string | null {
  try {
    const parsed = new URL(`${protocol}//${authority}`);
    return parsed.host.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Rejects cross-site browser requests and Cross-Site WebSocket Hijacking (CSWSH).
 * Always enforced even when password authentication is disabled (e.g. loopback or Tailscale-only setups).
 */
export function isSameOriginRequest(req: IncomingMessage): boolean {
  const fetchSiteHeader = req.headers["sec-fetch-site"];
  const fetchSite = (Array.isArray(fetchSiteHeader) ? fetchSiteHeader[0] : fetchSiteHeader)?.trim().toLowerCase();
  if (fetchSite === "cross-site") return false;

  const originHeader = req.headers.origin;
  const origin = (Array.isArray(originHeader) ? originHeader[0] : originHeader)?.trim();
  if (!origin) return true;
  if (origin === "null") return false;

  const hostHeader = req.headers.host;
  const host = (Array.isArray(hostHeader) ? hostHeader[0] : hostHeader)?.trim();
  if (!host) return false;

  let originUrl: URL;
  try { originUrl = new URL(origin); }
  catch { return false; }
  if (originUrl.protocol !== "http:" && originUrl.protocol !== "https:") return false;

  const expectedAuthority = normalizeAuthority(host, originUrl.protocol);
  const actualAuthority = normalizeAuthority(originUrl.host, originUrl.protocol);
  return expectedAuthority !== null && actualAuthority !== null && expectedAuthority === actualAuthority;
}

export function describeBrowserUserAgent(userAgent: string | undefined): string {
  const ua = userAgent ?? "";
  if (!ua.trim()) return "Browser";

  let browser = "Browser";
  if (/Edg\//i.test(ua) || /EdgA\//i.test(ua) || /EdgiOS\//i.test(ua)) browser = "Edge";
  else if (/OPR\//i.test(ua) || /Opera/i.test(ua)) browser = "Opera";
  else if (/Firefox\//i.test(ua) || /FxiOS\//i.test(ua)) browser = "Firefox";
  else if (/Chrome\//i.test(ua) || /CriOS\//i.test(ua)) browser = "Chrome";
  else if (/Safari\//i.test(ua)) browser = "Safari";

  let os: string | null = null;
  if (/iPhone|iPad|iPod/i.test(ua)) os = "iOS";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/Mac OS X|Macintosh/i.test(ua)) os = "macOS";
  else if (/Windows/i.test(ua)) os = "Windows";
  else if (/CrOS/i.test(ua)) os = "ChromeOS";
  else if (/Linux/i.test(ua)) os = "Linux";

  return os ? `${browser} · ${os}` : browser;
}

export class LoginRateLimiter {
  private readonly perClient = new Map<string, number[]>();
  private globalFailures: number[] = [];

  constructor(private readonly options: {
    readonly windowMs?: number;
    readonly maxPerClient?: number;
    readonly maxGlobal?: number;
    readonly now?: () => number;
  } = {}) {}

  private get windowMs(): number { return this.options.windowMs ?? 5 * 60 * 1000; }
  private get maxPerClient(): number { return this.options.maxPerClient ?? 10; }
  private get maxGlobal(): number { return this.options.maxGlobal ?? 60; }
  private now(): number { return (this.options.now ?? Date.now)(); }

  private prune(timestamps: number[], cutoff: number): number[] {
    let index = 0;
    while (index < timestamps.length && timestamps[index]! <= cutoff) index++;
    return index > 0 ? timestamps.slice(index) : timestamps;
  }

  check(clientKey: string): RateLimitStatus {
    const now = this.now();
    const cutoff = now - this.windowMs;
    this.globalFailures = this.prune(this.globalFailures, cutoff);
    const rawClient = this.perClient.get(clientKey);
    const clientFailures = rawClient ? this.prune(rawClient, cutoff) : [];
    if (clientFailures.length > 0) this.perClient.set(clientKey, clientFailures);
    else this.perClient.delete(clientKey);

    let oldestBlocking: number | null = null;
    if (clientFailures.length >= this.maxPerClient) oldestBlocking = clientFailures[0]!;
    if (this.globalFailures.length >= this.maxGlobal) {
      const globalOldest = this.globalFailures[0]!;
      oldestBlocking = oldestBlocking === null ? globalOldest : Math.max(oldestBlocking, globalOldest);
    }
    if (oldestBlocking === null) return { limited: false, retryAfterSeconds: 0 };
    const remainingMs = Math.max(1000, oldestBlocking + this.windowMs - now);
    return { limited: true, retryAfterSeconds: Math.ceil(remainingMs / 1000) };
  }

  recordFailure(clientKey: string): RateLimitStatus {
    const now = this.now();
    const cutoff = now - this.windowMs;
    this.globalFailures = this.prune(this.globalFailures, cutoff);
    this.globalFailures.push(now);
    const clientFailures = this.prune(this.perClient.get(clientKey) ?? [], cutoff);
    clientFailures.push(now);
    this.perClient.set(clientKey, clientFailures);
    if (this.perClient.size > 512) {
      for (const [key, list] of this.perClient) {
        const next = this.prune(list, cutoff);
        if (next.length === 0) this.perClient.delete(key);
        else this.perClient.set(key, next);
      }
    }
    return this.check(clientKey);
  }

  clear(clientKey: string): void {
    this.perClient.delete(clientKey);
  }
}

export class WebAccessAuthManager implements WebAccessAuthController {
  private passwordHash: string | null;
  private passwordUpdatedAt: string | null;
  private readonly sessions = new Map<string, StoredWebSession>();
  private readonly rateLimiter: LoginRateLimiter;
  private readonly now: () => number;

  constructor(private readonly options: {
    readonly initial?: StoredWebServerAuth;
    readonly persist?: (next: StoredWebServerAuth) => void;
    readonly onChanged?: () => void;
    readonly now?: () => number;
    readonly rateLimiter?: LoginRateLimiter;
  } = {}) {
    this.now = options.now ?? Date.now;
    this.rateLimiter = options.rateLimiter ?? new LoginRateLimiter({ now: this.now });
    const initial = options.initial ?? emptyStoredWebServerAuth;
    this.passwordHash = initial.passwordHash;
    this.passwordUpdatedAt = initial.passwordUpdatedAt;
    for (const session of initial.sessions) this.sessions.set(session.id, session);
    this.pruneExpired(false);
  }

  private snapshot(): StoredWebServerAuth {
    return {
      passwordHash: this.passwordHash,
      passwordUpdatedAt: this.passwordUpdatedAt,
      sessions: [...this.sessions.values()],
    };
  }

  private commit(notify = true): void {
    this.options.persist?.(this.snapshot());
    if (notify) this.options.onChanged?.();
  }

  private isExpired(session: StoredWebSession, nowMs: number): boolean {
    const seen = Date.parse(session.lastSeenAt);
    if (!Number.isFinite(seen)) return true;
    return nowMs - seen > webSessionTtlMs;
  }

  private pruneExpired(persistIfChanged: boolean, notify = false): boolean {
    const nowMs = this.now();
    let changed = false;
    for (const [id, session] of this.sessions) {
      if (this.isExpired(session, nowMs)) {
        this.sessions.delete(id);
        changed = true;
      }
    }
    if (changed && persistIfChanged) this.commit(notify);
    return changed;
  }

  isEnabled(): boolean {
    return this.passwordHash !== null;
  }

  state(activeConnectionsBySession: ReadonlyMap<string, number> = new Map()): WebServerAuthState {
    this.pruneExpired(true, false);
    const sessions: WebServerSession[] = [...this.sessions.values()]
      .sort((a, b) => Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt))
      .map(session => ({
        id: session.id,
        label: session.label,
        createdAt: session.createdAt,
        lastSeenAt: session.lastSeenAt,
        activeConnections: activeConnectionsBySession.get(session.id) ?? 0,
      }));
    return {
      passwordSet: this.passwordHash !== null,
      passwordUpdatedAt: this.passwordUpdatedAt,
      sessions,
    };
  }

  setPassword(password: string, options: { revokeSessions?: boolean } = {}): { revokedSessionIds: string[] } {
    this.passwordHash = hashWebPassword(password);
    this.passwordUpdatedAt = new Date(this.now()).toISOString();
    const revokeSessions = options.revokeSessions ?? true;
    const revokedSessionIds = revokeSessions ? [...this.sessions.keys()] : [];
    if (revokeSessions) this.sessions.clear();
    this.commit(true);
    return { revokedSessionIds };
  }

  clearPassword(): { revokedSessionIds: string[] } {
    const revokedSessionIds = [...this.sessions.keys()];
    this.passwordHash = null;
    this.passwordUpdatedAt = null;
    this.sessions.clear();
    this.commit(true);
    return { revokedSessionIds };
  }

  verifyPassword(password: string): boolean {
    if (!this.passwordHash) return false;
    return verifyWebPassword(password, this.passwordHash);
  }

  createSession(userAgent: string | undefined): { session: AuthenticatedWebSession; token: string } {
    this.pruneExpired(false);
    const id = randomUUID();
    const secret = randomBytes(32).toString("base64url");
    const timestamp = new Date(this.now()).toISOString();
    const record: StoredWebSession = {
      id,
      secretHash: hashSessionSecret(secret),
      label: describeBrowserUserAgent(userAgent),
      createdAt: timestamp,
      lastSeenAt: timestamp,
    };
    this.sessions.set(id, record);
    if (this.sessions.size > maxStoredSessions) {
      const oldest = [...this.sessions.values()].sort((a, b) => Date.parse(a.lastSeenAt) - Date.parse(b.lastSeenAt));
      for (let i = 0; i < oldest.length - maxStoredSessions; i++) {
        this.sessions.delete(oldest[i]!.id);
      }
    }
    this.commit(true);
    return {
      session: { id: record.id, label: record.label, createdAt: record.createdAt, lastSeenAt: record.lastSeenAt },
      token: `${id}.${secret}`,
    };
  }

  authenticateCookie(cookieHeader: string | undefined): AuthenticatedWebSession | null {
    if (!this.passwordHash) return null;
    const rawToken = parseCookieHeader(cookieHeader).get(webAuthCookieName);
    if (!rawToken) return null;
    const dot = rawToken.indexOf(".");
    if (dot <= 0 || dot >= rawToken.length - 1) return null;
    const id = rawToken.slice(0, dot);
    const secret = rawToken.slice(dot + 1);
    const stored = this.sessions.get(id);
    if (!stored) return null;
    if (this.isExpired(stored, this.now())) {
      this.sessions.delete(id);
      this.commit(true);
      return null;
    }
    if (!constantTimeHexEqual(hashSessionSecret(secret), stored.secretHash)) return null;
    return { id: stored.id, label: stored.label, createdAt: stored.createdAt, lastSeenAt: stored.lastSeenAt };
  }

  touchSession(sessionId: string): void {
    const stored = this.sessions.get(sessionId);
    if (!stored) return;
    const nowMs = this.now();
    const lastMs = Date.parse(stored.lastSeenAt);
    if (Number.isFinite(lastMs) && nowMs - lastMs < webSessionTouchIntervalMs) return;
    this.sessions.set(sessionId, { ...stored, lastSeenAt: new Date(nowMs).toISOString() });
    this.commit(true);
  }

  revokeSession(sessionId: string): boolean {
    if (!this.sessions.delete(sessionId)) return false;
    this.commit(true);
    return true;
  }

  revokeAllSessions(): string[] {
    const ids = [...this.sessions.keys()];
    if (ids.length === 0) return [];
    this.sessions.clear();
    this.commit(true);
    return ids;
  }

  checkLoginRateLimit(clientKey: string): RateLimitStatus {
    return this.rateLimiter.check(clientKey);
  }

  recordLoginFailure(clientKey: string): RateLimitStatus {
    return this.rateLimiter.recordFailure(clientKey);
  }

  clearLoginFailures(clientKey: string): void {
    this.rateLimiter.clear(clientKey);
  }
}

function prefersChinese(acceptLanguage: string | undefined): boolean {
  if (!acceptLanguage) return false;
  const first = acceptLanguage.split(",")[0]?.trim().toLowerCase() ?? "";
  return first.startsWith("zh");
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\"", "&quot;")
    .replaceAll("'", "&#39;");
}

/** Renders a minimal, zero-dependency sign-in document served before exposing main bundle or plugin metadata. */
export function renderWebAccessLoginPage(options: { readonly nonce: string; readonly acceptLanguage?: string }): {
  readonly html: string;
  readonly csp: string;
} {
  const zh = prefersChinese(options.acceptLanguage);
  const appName = zh ? applicationBrand.zh : applicationBrand.en;
  const copy = zh
    ? {
      lang: "zh-Hans",
      title: `登录 — ${appName}`,
      heading: `访问 ${appName}`,
      subtitle: "输入此桌面端设置的访问密码以继续。",
      label: "访问密码",
      placeholder: "输入访问密码",
      submit: "登录",
      submitting: "正在验证…",
      empty: "请输入访问密码。",
      invalid: "密码不正确。",
      rateLimited: "尝试次数过多，请稍后再试。",
      failed: "无法完成验证，请确认桌面端正在运行。",
    }
    : {
      lang: "en",
      title: `Sign in — ${appName}`,
      heading: `Sign in to ${appName}`,
      subtitle: "Enter the access password configured on this desktop instance.",
      label: "Access password",
      placeholder: "Enter access password",
      submit: "Sign in",
      submitting: "Signing in…",
      empty: "Enter the access password.",
      invalid: "Incorrect password.",
      rateLimited: "Too many attempts. Try again shortly.",
      failed: "Could not verify password. Check that the desktop app is running.",
    };

  const nonce = escapeHtml(options.nonce);
  const csp = `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; img-src 'none'; base-uri 'none'; form-action 'self'`;
  const clientMessages = JSON.stringify({
    submit: copy.submit,
    submitting: copy.submitting,
    empty: copy.empty,
    invalid: copy.invalid,
    rateLimited: copy.rateLimited,
    failed: copy.failed,
    loginPath: webAuthLoginPath,
  }).replaceAll("</", "<\\/");

  const html = `<!doctype html>
<html lang="${copy.lang}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta http-equiv="Content-Security-Policy" content="${csp}" />
  <title>${escapeHtml(copy.title)}</title>
  <style nonce="${nonce}">
    :root {
      color-scheme: light dark;
      --bg: #f5f5f4;
      --card: #ffffff;
      --border: rgba(0, 0, 0, 0.1);
      --fg: #18181b;
      --muted: #52525b;
      --input-bg: #ffffff;
      --primary: #18181b;
      --primary-fg: #fafafa;
      --error: #dc2626;
      --ring: rgba(24, 24, 27, 0.25);
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #111113;
        --card: #1a1a1e;
        --border: rgba(255, 255, 255, 0.12);
        --fg: #f4f4f5;
        --muted: #a1a1aa;
        --input-bg: #141417;
        --primary: #f4f4f5;
        --primary-fg: #18181b;
        --error: #f87171;
        --ring: rgba(244, 244, 245, 0.25);
      }
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      padding: 24px;
      background: var(--bg);
      color: var(--fg);
      font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
    }
    main {
      width: 100%;
      max-width: 380px;
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 28px;
      box-shadow: 0 8px 30px rgba(0, 0, 0, 0.08);
    }
    .brand {
      font-size: 24px;
      line-height: 1;
      margin-bottom: 12px;
    }
    h1 {
      margin: 0 0 6px;
      font-size: 18px;
      font-weight: 600;
      letter-spacing: -0.01em;
    }
    p.subtitle {
      margin: 0 0 20px;
      color: var(--muted);
      font-size: 13px;
    }
    label {
      display: block;
      font-size: 13px;
      font-weight: 500;
      margin-bottom: 6px;
    }
    input[type="password"] {
      width: 100%;
      height: 38px;
      padding: 0 12px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--input-bg);
      color: var(--fg);
      font: inherit;
      outline: none;
    }
    input[type="password"]:focus {
      border-color: var(--primary);
      box-shadow: 0 0 0 3px var(--ring);
    }
    .error {
      margin: 10px 0 0;
      min-height: 18px;
      font-size: 12.5px;
      color: var(--error);
    }
    button {
      margin-top: 14px;
      width: 100%;
      height: 38px;
      border: 0;
      border-radius: 8px;
      background: var(--primary);
      color: var(--primary-fg);
      font: inherit;
      font-weight: 500;
      cursor: pointer;
    }
    button:disabled {
      opacity: 0.6;
      cursor: default;
    }
  </style>
</head>
<body>
  <main>
    <div class="brand" aria-hidden="true">⁂</div>
    <h1>${escapeHtml(copy.heading)}</h1>
    <p class="subtitle">${escapeHtml(copy.subtitle)}</p>
    <form id="login-form" method="post" action="${webAuthLoginPath}">
      <label for="password">${escapeHtml(copy.label)}</label>
      <input id="password" name="password" type="password" autocomplete="current-password" placeholder="${escapeHtml(copy.placeholder)}" autofocus required />
      <p id="error" class="error" role="alert" aria-live="polite"></p>
      <button id="submit" type="submit">${escapeHtml(copy.submit)}</button>
    </form>
  </main>
  <script nonce="${nonce}">
    const cfg = ${clientMessages};
    const form = document.getElementById("login-form");
    const input = document.getElementById("password");
    const errorEl = document.getElementById("error");
    const button = document.getElementById("submit");
    form.addEventListener("submit", async event => {
      event.preventDefault();
      const password = input.value;
      if (!password) {
        errorEl.textContent = cfg.empty;
        input.focus();
        return;
      }
      errorEl.textContent = "";
      button.disabled = true;
      button.textContent = cfg.submitting;
      try {
        const res = await fetch(cfg.loginPath, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ password }),
        });
        if (res.ok) {
          window.location.replace("/");
          return;
        }
        if (res.status === 429) {
          errorEl.textContent = cfg.rateLimited;
        } else if (res.status === 401) {
          errorEl.textContent = cfg.invalid;
          input.select();
          input.focus();
        } else {
          errorEl.textContent = cfg.failed;
        }
      } catch {
        errorEl.textContent = cfg.failed;
      } finally {
        button.disabled = false;
        button.textContent = cfg.submit;
      }
    });
  </script>
</body>
</html>`;

  return { html, csp };
}
