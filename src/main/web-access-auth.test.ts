import type { IncomingMessage } from "node:http";
import { describe, expect, it } from "vitest";
import { webServerPasswordMaxLength } from "@asterism-app/runtime/shared/web-server.ts";
import {
  describeBrowserUserAgent, formatClearSessionCookie, formatSessionCookie, hashWebPassword, isHttpsRequest,
  isSameOriginRequest, LoginRateLimiter, normalizeClientAddress, parseCookieHeader, verifyWebPassword,
  webAuthCookieName, WebAccessAuthManager, webSessionTtlMs, type StoredWebServerAuth,
} from "./web-access-auth.ts";
import { renderWebAccessLoginPage } from "./web-access-login-page.ts";

function fakeRequest(headers: Record<string, string | undefined>, encrypted = false): IncomingMessage {
  return { headers, socket: { encrypted } } as unknown as IncomingMessage;
}

describe("web-access-auth primitives", () => {
  it("hashes and verifies passwords asynchronously with scrypt while rejecting wrong passwords and malformed hashes", async () => {
    const hash = await hashWebPassword("correct-horse-battery");
    expect(hash.startsWith("scrypt:")).toBe(true);
    expect(hash).not.toContain("correct-horse-battery");
    expect(await verifyWebPassword("correct-horse-battery", hash)).toBe(true);
    expect(await verifyWebPassword("wrong-password", hash)).toBe(false);
    expect(await verifyWebPassword("correct-horse-battery", "not-a-valid-hash")).toBe(false);
    expect(await verifyWebPassword("correct-horse-battery", "scrypt:0:8:1:aa:bb")).toBe(false);
  });

  it("normalizes IPv4-mapped IPv6 addresses to canonical IPv4 client keys", () => {
    expect(normalizeClientAddress("::ffff:127.0.0.1")).toBe("127.0.0.1");
    expect(normalizeClientAddress("::FFFF:192.168.1.42")).toBe("192.168.1.42");
    expect(normalizeClientAddress("127.0.0.1")).toBe("127.0.0.1");
    expect(normalizeClientAddress("::1")).toBe("::1");
    expect(normalizeClientAddress("FE80::1")).toBe("fe80::1");
    expect(normalizeClientAddress(undefined)).toBe("unknown");
  });

  it("parses and formats session cookies with Secure only for HTTPS requests", () => {
    const parsed = parseCookieHeader(`other=1; ${webAuthCookieName}="sid.sec"; extra=2`);
    expect(parsed.get(webAuthCookieName)).toBe("sid.sec");
    expect(parsed.get("other")).toBe("1");

    const plainCookie = formatSessionCookie("sid.sec", false);
    expect(plainCookie).toContain(`${webAuthCookieName}=sid.sec`);
    expect(plainCookie).toContain("HttpOnly");
    expect(plainCookie).toContain("SameSite=Strict");
    expect(plainCookie).not.toContain("Secure");

    const tlsCookie = formatSessionCookie("sid.sec", true);
    expect(tlsCookie).toContain("Secure");
    expect(formatClearSessionCookie(true)).toContain("Max-Age=0");
    expect(formatClearSessionCookie(true)).toContain("Secure");

    expect(isHttpsRequest(fakeRequest({}))).toBe(false);
    expect(isHttpsRequest(fakeRequest({}, true))).toBe(true);
    expect(isHttpsRequest(fakeRequest({ "x-forwarded-proto": "https, http" }))).toBe(true);
  });

  it("enforces same-origin checks and rejects CSWSH / cross-site browser requests", () => {
    expect(isSameOriginRequest(fakeRequest({ host: "127.0.0.1:3920", origin: "http://127.0.0.1:3920" }))).toBe(true);
    expect(isSameOriginRequest(fakeRequest({ host: "asterism.example.com:443", origin: "https://asterism.example.com" }))).toBe(true);
    expect(isSameOriginRequest(fakeRequest({ host: "100.64.1.5:3920", origin: "http://evil.example" }))).toBe(false);
    expect(isSameOriginRequest(fakeRequest({ host: "127.0.0.1:3920", origin: "http://127.0.0.1:9999" }))).toBe(false);
    expect(isSameOriginRequest(fakeRequest({ host: "127.0.0.1:3920", origin: "null" }))).toBe(false);
    expect(isSameOriginRequest(fakeRequest({ host: "127.0.0.1:3920", "sec-fetch-site": "cross-site" }))).toBe(false);
    expect(isSameOriginRequest(fakeRequest({ host: "127.0.0.1:3920" }))).toBe(true);
  });

  it("summarizes common browser and OS user agents", () => {
    expect(describeBrowserUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")).toBe("Chrome · macOS");
    expect(describeBrowserUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1")).toBe("Safari · iOS");
    expect(describeBrowserUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0")).toBe("Edge · Windows");
    expect(describeBrowserUserAgent("Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0")).toBe("Firefox · Linux");
    expect(describeBrowserUserAgent(undefined)).toBe("Browser");
  });

  it("rate-limits repeated login failures per client and globally with accurate retry-after and reset", () => {
    let now = 10_000;
    const limiter = new LoginRateLimiter({ windowMs: 60_000, maxPerClient: 3, maxGlobal: 5, now: () => now });
    expect(limiter.recordFailure("10.0.0.1").limited).toBe(false);
    now += 10_000;
    expect(limiter.recordFailure("10.0.0.1").limited).toBe(false);
    now += 10_000;
    const blocked = limiter.recordFailure("10.0.0.1");
    expect(blocked.limited).toBe(true);
    // Failures at 10s, 20s, 30s; oldest blocking is 10s, window ends at 70s => 40s left.
    expect(blocked.retryAfterSeconds).toBe(40);

    // Recording a 4th failure at 40s shifts the oldest blocking failure to 20s => 40s left, not 30s.
    now += 10_000;
    const shifted = limiter.recordFailure("10.0.0.1");
    expect(shifted.limited).toBe(true);
    expect(shifted.retryAfterSeconds).toBe(40);

    expect(limiter.check("10.0.0.2").limited).toBe(false);
    limiter.clear("10.0.0.1");
    expect(limiter.check("10.0.0.1").limited).toBe(false);

    // Hit global limit across clients, then verify reset() clears both global and per-client counters.
    limiter.recordFailure("10.0.0.2");
    expect(limiter.check("10.0.0.3").limited).toBe(true);
    limiter.reset();
    expect(limiter.check("10.0.0.3").limited).toBe(false);
  });

  it("persists sessions across reloads, resets lockouts on password change, evicts oldest sessions, and expires stale sessions", async () => {
    let now = Date.parse("2026-12-10T08:00:00.000Z");
    let persisted: StoredWebServerAuth | undefined;
    const manager = new WebAccessAuthManager({
      now: () => now,
      maxSessions: 2,
      rateLimiter: new LoginRateLimiter({ windowMs: 60_000, maxPerClient: 1, maxGlobal: 1, now: () => now }),
      persist: next => { persisted = next; },
    });

    await manager.setPassword("secret-passphrase");
    expect(manager.isEnabled()).toBe(true);
    expect(persisted?.passwordHash).toBeTruthy();

    // Trigger lockout, then verify setPassword clears rate-limit lockouts.
    expect(manager.recordLoginFailure("10.0.0.1").limited).toBe(true);
    await manager.setPassword("secret-passphrase", { revokeSessions: false });
    expect(manager.checkLoginRateLimit("10.0.0.1").limited).toBe(false);

    const first = manager.createSession("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131.0 Safari/537.36");
    now += 1000;
    const second = manager.createSession("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Firefox/132.0");
    expect(first.evictedSessionIds).toEqual([]);
    expect(second.evictedSessionIds).toEqual([]);

    // Rehydrate from persisted state as on desktop restart.
    const reloaded = new WebAccessAuthManager({
      initial: persisted,
      now: () => now,
      maxSessions: 2,
      rateLimiter: new LoginRateLimiter({ windowMs: 60_000, maxPerClient: 1, maxGlobal: 1, now: () => now }),
      persist: next => { persisted = next; },
    });
    expect(reloaded.authenticateCookie(`${webAuthCookieName}=${first.token}`)?.id).toBe(first.session.id);
    expect(reloaded.authenticateCookie(`${webAuthCookieName}=${first.session.id}.wrong`)).toBeNull();

    // Rotating password with revokeSessions: false preserves active sessions.
    await reloaded.setPassword("new-secret-passphrase", { revokeSessions: false });
    expect(await reloaded.verifyPassword("new-secret-passphrase")).toBe(true);
    expect(await reloaded.verifyPassword("secret-passphrase")).toBe(false);
    expect(reloaded.authenticateCookie(`${webAuthCookieName}=${first.token}`)?.id).toBe(first.session.id);

    // Creating a third session beyond maxSessions evicts the oldest session.
    now += 1000;
    const third = reloaded.createSession("Mozilla/5.0 Safari/604.1");
    expect(third.evictedSessionIds).toEqual([first.session.id]);
    expect(reloaded.authenticateCookie(`${webAuthCookieName}=${first.token}`)).toBeNull();
    expect(reloaded.authenticateCookie(`${webAuthCookieName}=${second.token}`)?.id).toBe(second.session.id);

    // Revoking one session leaves the other intact.
    expect(reloaded.revokeSession(second.session.id)).toBe(true);
    expect(reloaded.authenticateCookie(`${webAuthCookieName}=${second.token}`)).toBeNull();
    expect(reloaded.authenticateCookie(`${webAuthCookieName}=${third.token}`)?.id).toBe(third.session.id);

    // Advancing past TTL expires the remaining session.
    now += webSessionTtlMs + 1000;
    expect(reloaded.authenticateCookie(`${webAuthCookieName}=${third.token}`)).toBeNull();
    expect(reloaded.state().sessions).toHaveLength(0);

    // clearPassword also clears active rate-limit lockouts.
    expect(reloaded.recordLoginFailure("10.0.0.9").limited).toBe(true);
    reloaded.clearPassword();
    expect(reloaded.checkLoginRateLimit("10.0.0.9").limited).toBe(false);
  });

  it("renders login page with HTTP-only frame-ancestors CSP and password maxlength", () => {
    const { html, csp } = renderWebAccessLoginPage({ nonce: "test-nonce", acceptLanguage: "zh-CN,zh;q=0.9" });
    expect(csp).toContain("frame-ancestors 'none'");
    const metaMatch = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/);
    expect(metaMatch?.[1]).toBeTruthy();
    expect(metaMatch?.[1]).not.toContain("frame-ancestors");
    expect(html).toContain(`maxlength="${webServerPasswordMaxLength}"`);
    expect(html).toContain("访问密码");
  });
});
