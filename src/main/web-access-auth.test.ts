import type { IncomingMessage } from "node:http";
import { describe, expect, it } from "vitest";
import {
  describeBrowserUserAgent, formatClearSessionCookie, formatSessionCookie, hashWebPassword, isHttpsRequest,
  isSameOriginRequest, LoginRateLimiter, parseCookieHeader, verifyWebPassword, webAuthCookieName,
  WebAccessAuthManager, webSessionTtlMs, type StoredWebServerAuth,
} from "./web-access-auth.ts";

function fakeRequest(headers: Record<string, string | undefined>, encrypted = false): IncomingMessage {
  return { headers, socket: { encrypted } } as unknown as IncomingMessage;
}

describe("web-access-auth primitives", () => {
  it("hashes and verifies passwords with scrypt while rejecting wrong passwords and malformed hashes", () => {
    const hash = hashWebPassword("correct-horse-battery");
    expect(hash.startsWith("scrypt:")).toBe(true);
    expect(hash).not.toContain("correct-horse-battery");
    expect(verifyWebPassword("correct-horse-battery", hash)).toBe(true);
    expect(verifyWebPassword("wrong-password", hash)).toBe(false);
    expect(verifyWebPassword("correct-horse-battery", "not-a-valid-hash")).toBe(false);
    expect(verifyWebPassword("correct-horse-battery", "scrypt:0:8:1:aa:bb")).toBe(false);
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

  it("rate-limits repeated login failures per client and globally until the window passes", () => {
    let now = 10_000;
    const limiter = new LoginRateLimiter({ windowMs: 60_000, maxPerClient: 3, maxGlobal: 5, now: () => now });
    expect(limiter.recordFailure("10.0.0.1").limited).toBe(false);
    expect(limiter.recordFailure("10.0.0.1").limited).toBe(false);
    const blocked = limiter.recordFailure("10.0.0.1");
    expect(blocked.limited).toBe(true);
    expect(blocked.retryAfterSeconds).toBe(60);

    expect(limiter.check("10.0.0.2").limited).toBe(false);
    limiter.clear("10.0.0.1");
    expect(limiter.check("10.0.0.1").limited).toBe(false);

    now += 61_000;
    expect(limiter.check("10.0.0.1").limited).toBe(false);
  });

  it("persists sessions across reloads, expires stale sessions, and supports selective vs full revocation", () => {
    let now = Date.parse("2026-12-10T08:00:00.000Z");
    let persisted: StoredWebServerAuth | undefined;
    const manager = new WebAccessAuthManager({
      now: () => now,
      persist: next => { persisted = next; },
    });

    manager.setPassword("secret-passphrase");
    expect(manager.isEnabled()).toBe(true);
    expect(persisted?.passwordHash).toBeTruthy();

    const first = manager.createSession("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131.0 Safari/537.36");
    const second = manager.createSession("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Firefox/132.0");

    // Rehydrate from persisted state as on desktop restart.
    const reloaded = new WebAccessAuthManager({
      initial: persisted,
      now: () => now,
      persist: next => { persisted = next; },
    });
    expect(reloaded.authenticateCookie(`${webAuthCookieName}=${first.token}`)?.id).toBe(first.session.id);
    expect(reloaded.authenticateCookie(`${webAuthCookieName}=${first.session.id}.wrong`)).toBeNull();

    // Rotating password with revokeSessions: false preserves active sessions.
    reloaded.setPassword("new-secret-passphrase", { revokeSessions: false });
    expect(reloaded.verifyPassword("new-secret-passphrase")).toBe(true);
    expect(reloaded.verifyPassword("secret-passphrase")).toBe(false);
    expect(reloaded.authenticateCookie(`${webAuthCookieName}=${first.token}`)?.id).toBe(first.session.id);

    // Revoking one session leaves the other intact.
    expect(reloaded.revokeSession(first.session.id)).toBe(true);
    expect(reloaded.authenticateCookie(`${webAuthCookieName}=${first.token}`)).toBeNull();
    expect(reloaded.authenticateCookie(`${webAuthCookieName}=${second.token}`)?.id).toBe(second.session.id);

    // Advancing past TTL expires the remaining session.
    now += webSessionTtlMs + 1000;
    expect(reloaded.authenticateCookie(`${webAuthCookieName}=${second.token}`)).toBeNull();
    expect(reloaded.state().sessions).toHaveLength(0);
  });
});
