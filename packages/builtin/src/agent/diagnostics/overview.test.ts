import { describe, expect, it } from "vitest";
import type { AgentRequestContextData } from "@asterism-app/builtin-api/contracts";
import type { DiagnosticRequest } from "./history.ts";
import { diagnosticOverview } from "./overview.ts";

const sent: AgentRequestContextData = { checkpointId: null, system: [{ kind: "system", from: "builtin", characters: 10 }], tools: ["resource_list"] };
function request(sequence: number, input: number | null, extra: Partial<DiagnosticRequest> = {}): DiagnosticRequest {
  return {
    id: `r${sequence}`, kind: "response", responseId: `r${sequence}`, model: "p/m", modelScope: "scope", createdAt: "2026-10-15T10:00:00Z",
    sequence, requestParentId: null, blocks: [], checkpoint: null, reasons: null, onTimeline: true, relatedInput: null, inputHasFiles: false,
    tokensBefore: null, sent,
    completion: input === null ? null : { finishReason: "stop", rawFinishReason: null, providerResponseId: null,
      usage: { input, output: 1, total: input + 1, reasoning: null, cacheRead: Math.floor(input / 2), cacheWrite: null } },
    ...extra,
  };
}
const compression = (sequence: number, tokensBefore: number) => request(sequence, 50, {
  id: `s${sequence}`, kind: "compression", responseId: null, sent: null, tokensBefore,
});
const pruning = (sequence: number, tokensBefore: number, reasons: Record<string, string>) => request(sequence, 50, {
  id: `k${sequence}`, kind: "pruning", responseId: null, sent: null, tokensBefore, reasons,
});

// Use only reported usage; deltas are valid only when model and system snapshots match and no effective maintenance intervenes.
describe("Diagnostic overview", () => {
  it("Provides deltas only between comparable adjacent requests and records effective pruning reviews and compressions in maintenance history", () => {
    const requests = [
      request(1, 1000), pruning(2, 1100, {}), request(3, 1500),
      request(4, 1800, { sent: { ...sent, tools: ["resource_list", "resource_call"] } }),
      pruning(5, 1850, { c1: "duplicate" }), request(6, 1200),
      compression(7, 1900), request(8, 600), request(9, 700, { sent: null }),
    ];
    const { trend, maintenance } = diagnosticOverview(requests.reverse(), () => null);
    expect(trend.map(point => [point.input, point.delta])).toEqual([
      [1000, null], [1500, 500], [1800, null], [1200, null], [600, null], [700, null],
    ]);
    expect(maintenance).toEqual([
      expect.objectContaining({ kind: "pruning", tokensBefore: 1850, after: 1200 }),
      expect.objectContaining({ kind: "compression", tokensBefore: 1900, after: 600 }),
    ]);
  });

  it("Cache hits include only work requests; headroom invalidates after compression or nonempty pruning, not an empty review", () => {
    const window = 100_000;
    const open = diagnosticOverview([request(1, 1000), compression(2, 900), request(3, 4000)], () => window);
    expect(open.cache).toEqual({ read: 500 + 2000, input: 5000 });
    expect(open.headroom).toEqual({ input: 4000, window, threshold: 83_616, remaining: 79_616 });
    expect(diagnosticOverview([request(1, 1000), compression(2, 900)], () => window).headroom).toBe("updated");
    expect(diagnosticOverview([request(1, 1000), pruning(2, 900, { c1: "old" })], () => window).headroom).toBe("updated");
    expect(diagnosticOverview([request(1, 1000), pruning(2, 900, {})], () => window).headroom).toEqual({
      input: 1000, window, threshold: 83_616, remaining: 82_616,
    });
    expect(diagnosticOverview([request(1, 1000)], () => null).headroom).toBe("unknown");
    expect(diagnosticOverview([request(1, null)], () => window)).toMatchObject({ cache: null, trend: [], headroom: null });
  });
});
