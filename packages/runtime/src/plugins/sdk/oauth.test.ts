import { createHash } from "node:crypto";
import { createServer } from "node:net";
import { expect, it } from "vitest";
import { PluginApiError, type Lifetime } from "@asterism-app/sdk/runtime";
import { bindOAuth } from "./oauth.ts";

/** Verify that a local loopback port is actually free to bind again. */
async function assertPortReleased(port: number) {
  await new Promise<void>((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(port, "127.0.0.1", () => probe.close(error => error ? reject(error) : resolve()));
  });
}

function createLifetime() {
  const controller = new AbortController();
  const cleanups: (() => void | Promise<void>)[] = [];
  const lifetime: Lifetime = {
    signal: controller.signal,
    defer(cleanup) {
      if (controller.signal.aborted) throw new PluginApiError("unavailable", "Scope ended.");
      cleanups.push(cleanup);
    },
  };
  async function end() {
    controller.abort(new Error("Plugin stopped."));
    for (const cleanup of [...cleanups].reverse()) await cleanup();
  }
  return { lifetime, end };
}

function fixture() {
  const { lifetime, end } = createLifetime();
  let available = true;
  const oauth = bindOAuth(lifetime, () => {
    if (!available) throw new PluginApiError("unavailable", "Plugin unavailable.");
  });
  return { oauth, end, disable: () => { available = false; } };
}

it("listenCallback ignores invalid callbacks and resolves once on a matching return", async () => {
  const { oauth, end } = fixture();
  try {
    const handle = await oauth.listenCallback({ path: "/cb", state: "expected-state" });
    expect(handle.redirectUri).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/cb$/u);
    expect(handle.state).toBe("expected-state");

    const wrongState = await fetch(`${handle.redirectUri}?state=wrong&code=no`);
    expect(wrongState.status).toBe(400);
    await wrongState.text();

    const wrongPath = await fetch(new URL("/other?state=expected-state&code=no", handle.redirectUri));
    expect(wrongPath.status).toBe(400);
    await wrongPath.text();

    const ok = await fetch(`${handle.redirectUri}?state=expected-state&code=abc123&extra=1`);
    expect(ok.status).toBe(200);
    await ok.text();

    const params = await handle.result;
    expect(params.get("code")).toBe("abc123");
    expect(params.get("extra")).toBe("1");
  } finally {
    await end();
  }
});

it("startAuthorizationCode generates PKCE S256 parameters and supports pkce: false", async () => {
  const { oauth, end } = fixture();
  try {
    const pkceHandle = await oauth.startAuthorizationCode({
      endpoint: "https://example.com/oauth/authorize",
      path: "/auth/callback",
      parameters: { client_id: "demo", scope: "read:user", state: "forged" },
    });
    try {
      const url = new URL(pkceHandle.url);
      expect(`${url.origin}${url.pathname}`).toBe("https://example.com/oauth/authorize");
      expect(url.searchParams.get("client_id")).toBe("demo");
      expect(url.searchParams.get("scope")).toBe("read:user");
      expect(url.searchParams.get("response_type")).toBe("code");
      expect(url.searchParams.get("redirect_uri")).toBe(pkceHandle.redirectUri);
      expect(url.searchParams.get("state")).toBe(pkceHandle.state);
      expect(pkceHandle.state).not.toBe("forged");
      expect(pkceHandle.verifier).toBeTypeOf("string");
      expect(url.searchParams.get("code_challenge_method")).toBe("S256");
      expect(url.searchParams.get("code_challenge")).toBe(
        createHash("sha256").update(pkceHandle.verifier!).digest("base64url"),
      );
    } finally {
      await pkceHandle.close();
    }

    const plainHandle = await oauth.startAuthorizationCode({
      endpoint: "https://example.com/oauth/authorize",
      pkce: false,
    });
    try {
      const url = new URL(plainHandle.url);
      expect(plainHandle.verifier).toBeUndefined();
      expect(url.searchParams.has("code_challenge")).toBe(false);
      expect(url.searchParams.has("code_challenge_method")).toBe(false);
    } finally {
      await plainHandle.close();
    }
  } finally {
    await end();
  }
});

it("rejects invalid callback and authorization options with invalid_argument", async () => {
  const { oauth, end } = fixture();
  try {
    await expect(oauth.listenCallback({ path: "no-leading-slash" })).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(oauth.listenCallback({ path: "/cb?foo=1" })).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(oauth.listenCallback({ port: -1 })).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(oauth.listenCallback({ port: 70000 })).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(oauth.listenCallback({ state: "   " })).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(oauth.listenCallback({ timeoutMs: 0 })).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(oauth.startAuthorizationCode({ endpoint: "javascript:alert(1)" })).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(oauth.startAuthorizationCode({ endpoint: "not a url" })).rejects.toMatchObject({ code: "invalid_argument" });
  } finally {
    await end();
  }
});

it("closes active listeners on caller abort, plugin shutdown, and surfaces port conflicts", async () => {
  const { oauth, end, disable } = fixture();
  try {
    const caller = new AbortController();
    const aborted = await oauth.listenCallback({ signal: caller.signal });
    const abortedPort = Number(new URL(aborted.redirectUri).port);
    caller.abort(new Error("caller-cancelled"));
    await expect(aborted.result).rejects.toThrow("caller-cancelled");
    await aborted.close();
    await assertPortReleased(abortedPort);

    // Reusing a port that is currently occupied fails with unavailable.
    const occupied = await oauth.listenCallback();
    const occupiedPort = Number(new URL(occupied.redirectUri).port);
    await expect(oauth.listenCallback({ port: occupiedPort })).rejects.toMatchObject({ code: "unavailable" });
    await occupied.close();
    await assertPortReleased(occupiedPort);

    // Lifetime shutdown rejects pending listeners and awaits server close before completing.
    const pending = await oauth.listenCallback({ timeoutMs: null });
    const pendingPort = Number(new URL(pending.redirectUri).port);
    await end();
    await expect(pending.result).rejects.toThrow("Plugin stopped.");
    await assertPortReleased(pendingPort);

    disable();
    await expect(oauth.listenCallback()).rejects.toMatchObject({ code: "unavailable" });
  } finally {
    await end();
  }
});
