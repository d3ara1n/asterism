import { describe, expect, it } from "vitest";
import {
  buildEvalWrapper,
  clipText,
  formatCdpRemoteObject,
  formatConsoleLogs,
  formatDomInspect,
  formatNetworkDetail,
  formatNetworkLogs,
  formatSnapshot,
} from "./snapshot.ts";
import type { ConsoleEntry, NetworkDetail, NetworkEntry } from "./contract.ts";

describe("formatSnapshot", () => {
  it("renders indented semantic outline with refs and state flags", () => {
    const result = formatSnapshot([
      { depth: 0, role: "main", name: "" },
      { depth: 1, role: "heading", name: "Sign in" },
      { depth: 1, role: "textbox", name: "Email", ref: "e1", value: "alice@example.com" },
      { depth: 1, role: "checkbox", name: "Remember me", ref: "e2", checked: true },
      { depth: 1, role: "button", name: "Continue", ref: "e3", disabled: true },
      { depth: 1, role: "link", name: "Reset", ref: "e4", href: "/reset" },
    ]);
    expect(result.truncated).toBe(false);
    expect(result.content).toBe([
      "- main",
      '  - heading "Sign in"',
      '  - [e1] textbox "Email" value="alice@example.com"',
      '  - [e2] checkbox "Remember me" checked',
      '  - [e3] button "Continue" disabled',
      '  - [e4] link "Reset" href="/reset"',
    ].join("\n"));
  });

  it("truncates cleanly when exceeding character budget", () => {
    const nodes = Array.from({ length: 30 }, (_, i) => ({
      depth: 0,
      role: "button",
      name: `Action number ${i}`,
      ref: `e${i + 1}`,
    }));
    const result = formatSnapshot(nodes, 120);
    expect(result.truncated).toBe(true);
    expect(result.content.length).toBeLessThanOrEqual(120);
  });
});

describe("clipText and diagnostic log formatters", () => {
  it("normalizes newlines and clips over-budget text", () => {
    const result = clipText("a\r\n\r\n\r\n\r\nb", 10);
    expect(result.content).toBe("a\n\nb");
    expect(result.truncated).toBe(false);
    expect(clipText("abcdefghij", 5)).toEqual({ content: "abcde", truncated: true });
  });

  it("filters console logs by error/warning, sinceId, and substring", () => {
    const entries: ConsoleEntry[] = [
      { id: 1, timestamp: 1700000000000, level: "log", text: "boot", location: null },
      { id: 2, timestamp: 1700000001000, level: "warning", text: "deprecated api", location: "app.js:12" },
      { id: 3, timestamp: 1700000002000, level: "pageerror", text: "boom", location: "main.js:99" },
    ];
    const filtered = formatConsoleLogs(entries, { onlyErrors: true });
    expect(filtered.truncated).toBe(false);
    expect(filtered.totalCount).toBe(2);
    expect(filtered.lastId).toBe(3);
    expect(filtered.content).not.toContain("boot");
    expect(filtered.content).toContain("[#2 ");
    expect(filtered.content).toContain("WARNING: deprecated api (app.js:12)");
    expect(filtered.content).toContain("PAGEERROR: boom (main.js:99)");

    const incremental = formatConsoleLogs(entries, { sinceId: 2 });
    expect(incremental.totalCount).toBe(1);
    expect(incremental.content).toContain("[#3 ");
    expect(incremental.content).not.toContain("[#2 ");

    const byFilter = formatConsoleLogs(entries, { filter: "DEPRECATED" });
    expect(byFilter.totalCount).toBe(1);
    expect(byFilter.content).toContain("deprecated api");
  });

  it("filters network entries by error, sinceId, resourceType, and URL substring", () => {
    const entries: NetworkEntry[] = [
      { id: 1, timestamp: 1, method: "GET", url: "http://localhost:3000/", resourceType: "document", status: 200, ok: true, error: null, durationMs: 12 },
      { id: 2, timestamp: 2, method: "POST", url: "http://localhost:3000/api/orders", resourceType: "fetch", status: 500, ok: false, error: null, durationMs: 45 },
      { id: 3, timestamp: 3, method: "GET", url: "http://localhost:3000/dead", resourceType: "xhr", status: null, ok: false, error: "net::ERR_CONNECTION_REFUSED", durationMs: 5 },
    ];
    const filtered = formatNetworkLogs(entries, { onlyErrors: true });
    expect(filtered.totalCount).toBe(2);
    expect(filtered.lastId).toBe(3);
    expect(filtered.content).not.toContain("200");
    expect(filtered.content).toContain("[#2] POST 500 [fetch] 45ms http://localhost:3000/api/orders");
    expect(filtered.content).toContain("[#3] GET FAILED(net::ERR_CONNECTION_REFUSED) [xhr] 5ms http://localhost:3000/dead");

    const onlyFetch = formatNetworkLogs(entries, { resourceType: "fetch", filter: "orders" });
    expect(onlyFetch.totalCount).toBe(1);
    expect(onlyFetch.content).toContain("[#2]");
  });

  it("formats single network request detail with headers and bodies", () => {
    const detail: NetworkDetail = {
      id: 7,
      timestamp: 100,
      method: "POST",
      url: "http://localhost:3000/api/login",
      resourceType: "fetch",
      status: 401,
      statusText: "Unauthorized",
      ok: false,
      error: null,
      durationMs: 28,
      mimeType: "application/json",
      requestHeaders: { "content-type": "application/json" },
      requestBody: '{"user":"alice"}',
      responseHeaders: { "content-type": "application/json" },
      responseBody: '{"error":"invalid credentials"}',
      bodyTruncated: false,
    };
    const formatted = formatNetworkDetail(detail);
    expect(formatted.truncated).toBe(false);
    expect(formatted.content).toContain("Request #7: POST http://localhost:3000/api/login");
    expect(formatted.content).toContain("Status: 401 Unauthorized");
    expect(formatted.content).toContain('{"user":"alice"}');
    expect(formatted.content).toContain('{"error":"invalid credentials"}');
  });

  it("formats DOM diagnostic output including hit-test occlusion and styles", () => {
    const out = formatDomInspect({
      tag: "button",
      id: "submit-btn",
      className: "primary large",
      role: "button",
      rect: { x: 10, y: 20, width: 120, height: 40 },
      inViewport: true,
      visible: true,
      disabled: false,
      overflow: { scrollWidth: 120, clientWidth: 120, scrollHeight: 40, clientHeight: 40 },
      hitTest: "covered by <div.modal-backdrop>",
      styles: { display: "inline-flex", zIndex: "10" },
      html: '<button id="submit-btn">Save</button>',
      htmlTruncated: false,
    });
    expect(out.content).toContain("<button#submit-btn.primary.large>");
    expect(out.content).toContain("hitTest=covered by <div.modal-backdrop>");
    expect(out.content).toContain("zIndex: 10");
  });
});

describe("CDP remote object formatting and eval wrapper", () => {
  it("formats object and array previews cleanly", () => {
    expect(formatCdpRemoteObject({ value: "hello" })).toBe("hello");
    expect(formatCdpRemoteObject({ subtype: "null" })).toBe("null");
    expect(
      formatCdpRemoteObject({
        type: "object",
        preview: {
          type: "object",
          overflow: false,
          properties: [
            { name: "ok", type: "boolean", value: "true" },
            { name: "msg", type: "string", value: "done" },
          ],
        },
      }),
    ).toBe('{ok: true, msg: "done"}');
    expect(
      formatCdpRemoteObject({
        type: "object",
        subtype: "array",
        preview: {
          type: "object",
          subtype: "array",
          overflow: true,
          properties: [
            { name: "0", type: "number", value: "1" },
            { name: "1", type: "number", value: "2" },
          ],
        },
      }),
    ).toBe("[1, 2, …]");
  });

  it("wraps both expressions and multi-statement bodies into evaluable async IIFEs", async () => {
    const exprResult = await eval(buildEvalWrapper("{ a: 1, b: 2 + 3 }"));
    expect(JSON.parse(exprResult)).toEqual({ a: 1, b: 5 });

    const bodyResult = await eval(buildEvalWrapper("const x = 6; const y = 7; return x * y;"));
    expect(bodyResult).toBe("42");

    const asyncBodyResult = await eval(buildEvalWrapper("const v = await Promise.resolve('ok'); return v;"));
    expect(asyncBodyResult).toBe('"ok"');

    const undefinedResult = await eval(buildEvalWrapper("const noop = 1;"));
    expect(undefinedResult).toBe("undefined");
  });
});
