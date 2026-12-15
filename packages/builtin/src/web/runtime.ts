import { webCard } from "../shared/card-appearance.ts";
import { defineModule, implementResource, implementCreation, implementTool, type CallResult, type ExternalUsageRecord } from "@asterism-app/sdk/runtime";
import type { Json, ResourceRef, WebFetchResult, WebSearchResult } from "@asterism-app/sdk/contracts";
import { WebResource, CreateWeb, WebView, WebSearch, WebFetch } from "./contract.ts";
import { exaWebProvider } from "./exa.ts";
import { parallelWebProvider } from "./parallel.ts";
import { perplexityWebProvider } from "./perplexity.ts";
import { tavilyWebProvider } from "./tavily.ts";
import { firecrawlWebProvider } from "./firecrawl.ts";
import { deepseekWebProvider } from "./deepseek.ts";
import { keenableWebProvider } from "./keenable.ts";
import { contextDevWebProvider } from "./context-dev.ts";
import { webToModel, webToolError } from "./projection.ts";
import { costOf, emptyWebStats, finishRequest, projectStats, startRequest, type WebRequestKind, type WebSessionStats } from "./stats.ts";

async function result<T extends Json>(work: () => Promise<T>, signal: AbortSignal, kind: WebRequestKind): Promise<CallResult<T>> {
  try { signal.throwIfAborted(); return { kind: "succeeded", data: await work() }; }
  catch (error) {
    if (signal.aborted) return { kind: "cancelled", message: "The web request was cancelled." };
    return { kind: "failed", error: webToolError(error, kind) };
  }
}
export default defineModule(plugin => {
  const objects = new Map<string, ResourceRef>();
  /** Per-session cumulative request statistics exist only during this run; rewind does not reset them because requests and costs have already occurred. */
  const sessions = new Map<string, WebSessionStats>();
  const notify = (sessionId?: string) => {
    for (const ref of objects.values()) if (sessionId === undefined || ref.sessionId === sessionId) plugin.object(ref.sessionId, WebResource, ref.id).invalidate();
  };
  plugin.lifetime.defer(plugin.webProviders.subscribe(() => notify()));
  const update = (sessionId: string, change: (stats: WebSessionStats) => WebSessionStats) => {
    sessions.set(sessionId, change(sessions.get(sessionId) ?? emptyWebStats()));
    notify(sessionId);
  };
  /** Records each request's duration, outcome, successful provider, and any reported monetary cost. */
  async function tracked<T extends WebSearchResult | WebFetchResult>(sessionId: string, kind: WebRequestKind, subject: string,
    work: () => Promise<T>, signal: AbortSignal): Promise<CallResult<T>> {
    const started = performance.now();
    update(sessionId, startRequest);
    const outcome = await result(work, signal, kind);
    const durationMs = performance.now() - started;
    const at = Date.now();
    const status = outcome.kind === "succeeded" ? "succeeded" : outcome.kind === "cancelled" ? "cancelled" : "failed";
    const costs = outcome.kind === "succeeded" ? costOf(outcome.data.usage) : [];
    update(sessionId, stats => finishRequest(stats, { kind, subject, outcome: status, at, durationMs, cost: costs }));
    const usageRecord: ExternalUsageRecord = {
      category: `web.${kind}`, provider: outcome.kind === "succeeded" ? outcome.data.provider : undefined,
      sessionId, quantity: 1, unit: "request", outcome: status, durationMs, recordedAt: at,
    };
    if (costs.length) {
      for (const item of costs) {
        plugin.telemetry.recordExternalUsage({ ...usageRecord, currency: item.currency, amount: item.amount });
      }
    } else {
      plugin.telemetry.recordExternalUsage(usageRecord);
    }
    return outcome;
  }
  return {
    webProviders: [exaWebProvider, parallelWebProvider, perplexityWebProvider, tavilyWebProvider, firecrawlWebProvider, deepseekWebProvider, keenableWebProvider, contextDevWebProvider],
    resources: [implementResource(WebResource, WebView, {
      guidelines: [
        "Search and page retrieval return documents with source URLs. Optional hints identify unavailable content or requested conditions that were adjusted, relaxed, or not applied.",
      ],
      card: webCard,
      template: { current: [] },
      creation: implementCreation(CreateWeb, { create: ({ title }) => ({ title, data: {} }) }),
      project: (_data, object) => ({
        configured: plugin.webProviders.list().some(state => state.enabled),
        stats: projectStats(sessions.get(object.ref.sessionId) ?? emptyWebStats()),
      }),
      inspect: async () => ({}),
      attach(_data, object, lifetime) { objects.set(object.ref.id, object.ref); lifetime.defer(() => { objects.delete(object.ref.id); }); },
    })],
    tools: [
      implementTool(WebSearch, {
        call: (_data, _target, request, { object, signal }) =>
          tracked(object.ref.sessionId, "search", request.query, () => plugin.web.search(request, { signal }), signal),
        toModel: webToModel,
      }),
      implementTool(WebFetch, {
        call: (_data, _target, request, { object, signal }) =>
          tracked(object.ref.sessionId, "fetch", request.url, () => plugin.web.fetch(request, { signal }), signal),
        toModel: webToModel,
      }),
    ],
  };
});
