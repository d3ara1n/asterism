import { describe, expect, it } from "vitest";
import {
  bindHostScope, formatServerUrl, isLoopbackHost, normalizeBindHost,
  webServerPasswordSchema, webServerPreferenceSchema,
} from "./web-server.ts";

describe("web-server address validation and formatting", () => {
  it("accepts IPv4, IPv6, and plain hostnames while stripping IPv6 brackets", () => {
    expect(normalizeBindHost("127.0.0.1")).toBe("127.0.0.1");
    expect(normalizeBindHost("0.0.0.0")).toBe("0.0.0.0");
    expect(normalizeBindHost("100.64.12.3")).toBe("100.64.12.3");
    expect(normalizeBindHost("[::1]")).toBe("::1");
    expect(normalizeBindHost("::")).toBe("::");
    expect(normalizeBindHost("localhost")).toBe("localhost");
  });

  it("rejects URLs, ports, paths, and invalid octets", () => {
    expect(normalizeBindHost("http://127.0.0.1")).toBeNull();
    expect(normalizeBindHost("127.0.0.1:3920")).toBeNull();
    expect(normalizeBindHost("127.0.0.1/path")).toBeNull();
    expect(normalizeBindHost("999.0.0.1")).toBeNull();
    expect(normalizeBindHost("   ")).toBeNull();
  });

  it("formats IPv4 and IPv6 listening URLs cleanly", () => {
    expect(formatServerUrl("127.0.0.1", 3920)).toBe("http://127.0.0.1:3920");
    expect(formatServerUrl("::1", 3920)).toBe("http://[::1]:3920");
  });

  it("classifies loopback vs network hosts and maps bind host scopes", () => {
    expect(isLoopbackHost("127.0.0.1")).toBe(true);
    expect(isLoopbackHost("127.0.1.1")).toBe(true);
    expect(isLoopbackHost("localhost")).toBe(true);
    expect(isLoopbackHost("::1")).toBe(true);
    expect(isLoopbackHost("[::1]")).toBe(true);
    expect(isLoopbackHost("0.0.0.0")).toBe(false);
    expect(isLoopbackHost("::")).toBe(false);
    expect(isLoopbackHost("192.168.1.10")).toBe(false);
    expect(isLoopbackHost("100.64.12.3")).toBe(false);
    expect(bindHostScope("127.0.0.1")).toBe("local");
    expect(bindHostScope("0.0.0.0")).toBe("network");
    expect(bindHostScope("::1")).toBe("custom");
    expect(bindHostScope("100.64.12.3")).toBe("custom");
  });

  it("validates port bounds in webServerPreferenceSchema", () => {
    expect(webServerPreferenceSchema.safeParse({ enabled: true, host: "127.0.0.1", port: 0 }).success).toBe(false);
    expect(webServerPreferenceSchema.safeParse({ enabled: true, host: "127.0.0.1", port: 65536 }).success).toBe(false);
    expect(webServerPreferenceSchema.parse({ enabled: true, host: " [::1] ", port: 8080 })).toEqual({
      enabled: true, host: "::1", port: 8080,
    });
  });

  it("validates access password length and non-blank constraint", () => {
    expect(webServerPasswordSchema.safeParse("short").success).toBe(false);
    expect(webServerPasswordSchema.safeParse("        ").success).toBe(false);
    expect(webServerPasswordSchema.safeParse("a".repeat(257)).success).toBe(false);
    expect(webServerPasswordSchema.safeParse("valid-pass-123").success).toBe(true);
  });
});
