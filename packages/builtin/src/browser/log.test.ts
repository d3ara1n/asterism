import { describe, expect, it } from "vitest";
import type { ConsoleEntry, NetworkEntry } from "./contract.ts";
import { applyLogFrame, BrowserLog, consoleError, MAX_LOG_ENTRIES, networkError } from "./log.ts";

function request(id: number): NetworkEntry {
  return { id, method: "GET", url: `https://example.test/${id}`, resourceType: "fetch",
    timestamp: id, status: null, ok: null, error: null, durationMs: null };
}

describe("Browser diagnostics", () => {
  it("updates the retained request after eviction without replacing neighboring panel rows", () => {
    const log = new BrowserLog(networkError);
    log.append({ ...request(1), status: 500 });
    for (let id = 2; id <= MAX_LOG_ENTRIES; id++) log.append(request(id));
    const panel: NetworkEntry[] = [];
    log.subscribe(new AbortController().signal, frame => applyLogFrame(panel, structuredClone(frame)));
    const neighbor = panel[2];
    expect(log.errorCount).toBe(1);
    expect(log.append(request(MAX_LOG_ENTRIES + 1))?.id).toBe(1);
    expect(log.errorCount).toBe(0);
    log.update(2, entry => ({ ...entry, status: 404 }));
    log.update(1, entry => ({ ...entry, status: 200 }));
    expect(panel[0]).toMatchObject({ id: 2, status: 404 });
    expect(panel[1]).toBe(neighbor);
    expect(panel).toHaveLength(MAX_LOG_ENTRIES);
    expect(panel.at(-1)?.id).toBe(MAX_LOG_ENTRIES + 1);
    expect(log.errorCount).toBe(1);
  });

  it("counts a failed request once and does not resurrect it after a clear", () => {
    const log = new BrowserLog(networkError);
    const panel: NetworkEntry[] = [];
    log.subscribe(new AbortController().signal, frame => applyLogFrame(panel, frame));
    log.append(request(8));
    log.update(8, entry => ({ ...entry, status: 503 }));
    log.update(8, entry => ({ ...entry, error: "net::ERR_FAILED" }));
    expect(log.errorCount).toBe(1);
    log.clear();
    log.append(request(12));
    log.update(8, entry => ({ ...entry, status: 500 }));
    log.update(12, entry => ({ ...entry, error: "net::ERR_ABORTED" }));
    expect(log.errorCount).toBe(0);
    expect(panel).toMatchObject([{ id: 12, error: "net::ERR_ABORTED" }]);
  });

  it("reopens from current diagnostics without replaying changes to a closed panel", () => {
    const log = new BrowserLog(consoleError);
    const panel: ConsoleEntry[] = [];
    const first = new AbortController();
    log.subscribe(first.signal, frame => applyLogFrame(panel, frame));
    const entry = { id: 1, level: "error", timestamp: 1, text: "Old", location: null };
    log.append(entry);
    first.abort();
    log.clear();
    log.append({ ...entry, id: 2, level: "warning", text: "Warning" });
    log.append({ ...entry, id: 3, level: "pageerror", text: "Uncaught" });
    expect(panel.map(item => item.text)).toEqual(["Old"]);
    expect(log.errorCount).toBe(1);
    log.subscribe(new AbortController().signal, frame => applyLogFrame(panel, frame));
    expect(panel.map(item => item.text)).toEqual(["Warning", "Uncaught"]);
  });
});
