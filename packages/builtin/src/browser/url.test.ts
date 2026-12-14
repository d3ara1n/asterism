import { describe, expect, it } from "vitest";
import { defaultTitleForUrl, formatBytes, normalizeUrl } from "./url.ts";

describe("normalizeUrl", () => {
  it("defaults loopback hosts to http and remote hosts to https", () => {
    expect(normalizeUrl("localhost:3000")).toBe("http://localhost:3000/");
    expect(normalizeUrl("127.0.0.1:5173/app")).toBe("http://127.0.0.1:5173/app");
    expect(normalizeUrl("example.com/docs")).toBe("https://example.com/docs");
  });

  it("preserves explicit allowed schemes and blank input", () => {
    expect(normalizeUrl("")).toBe("about:blank");
    expect(normalizeUrl("about:blank")).toBe("about:blank");
    expect(normalizeUrl("http://example.com")).toBe("http://example.com/");
    expect(normalizeUrl("https://example.com/a?b=1")).toBe("https://example.com/a?b=1");
  });

  it("rejects unsupported schemes", () => {
    expect(() => normalizeUrl("javascript:alert(1)")).toThrow(/Unsupported URL scheme/);
    expect(() => normalizeUrl("chrome://settings")).toThrow(/Unsupported URL scheme/);
  });
});

describe("defaultTitleForUrl", () => {
  it("extracts host for http(s) URLs and falls back to Browser", () => {
    expect(defaultTitleForUrl("http://localhost:3000/login")).toBe("localhost:3000");
    expect(defaultTitleForUrl("https://asterism.dearain.dev/")).toBe("asterism.dearain.dev");
    expect(defaultTitleForUrl("about:blank")).toBe("Browser");
  });
});

describe("formatBytes", () => {
  it("formats byte magnitudes cleanly", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(180 * 1024 * 1024)).toBe("180.0 MB");
  });
});
