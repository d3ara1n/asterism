import { Keenable, KeenableAPIError, KeenableInvalidRequestError, type SearchOptions } from "keenable";
import { z } from "zod";
import { jsonSchema, present, webUrlSchema, type WebHint, type WebResponse, type WebSearchRequest } from "@asterism-app/sdk/contracts";
import { WebError, type WebProviderDefinition } from "@asterism-app/sdk/runtime";
import { builtin } from "@asterism-app/builtin-api/contracts";
import { webMessages as messages } from "../messages/web.ts";
import { parseWebResponse } from "./response.ts";
import { searchResultLimit } from "./search-options.ts";

const usageSchema = z.object({
  sku: z.string().optional(), amount: z.number().optional(), credits: z.number().optional(),
  cost: z.object({ amount: z.number(), currency: z.string() }).nullish(),
}).nullish();
const searchEnvelope = z.object({
  results: z.array(z.object({ url: webUrlSchema, title: z.string(), snippet: z.string() }).catchall(jsonSchema)),
  warnings: z.array(z.object({ code: z.string().optional(), message: z.string() }).catchall(jsonSchema)).optional(),
}).catchall(jsonSchema);
const fetchEnvelope = z.object({ results: z.array(z.record(z.string(), jsonSchema)).max(1) }).catchall(jsonSchema);
const pageErrorSchema = z.object({
  status: z.number().int().min(400).max(599).optional(),
  code: z.string().optional(), error: z.string().optional(), message: z.string().optional(),
});
const KeenableDocumentDetails = builtin.data("web.keenable.document", z.object({}).catchall(jsonSchema));
const KeenableResponseDetails = builtin.data("web.keenable.response", z.object({}).catchall(jsonSchema));

function searchOptions(request: WebSearchRequest, mode?: SearchOptions["mode"]) {
  const hints: WebHint[] = [];
  for (const parameter of ["language", "region"] as const) if (request[parameter]) {
    hints.push({ code: "unsupported_parameter", parameter, message: `Keenable did not apply the requested ${parameter} preference.` });
  }
  const domains = request.includeDomains ?? [];
  // The site parameter takes one host. Multi-site filters use query operators instead.
  if (domains.length > 1 && domains.some(domain => !/^[\p{L}\p{N}.-]+$/u.test(domain))) {
    throw new WebError("invalid_request", "Keenable requires domain names for a multi-site search.");
  }
  const query = domains.length > 1 ? `${request.query} (${domains.map(domain => `site:${domain}`).join(" OR ")})` : request.query;
  const options: SearchOptions = {
    ...(mode && { mode }),
    site: domains.length === 1 ? domains[0] : undefined,
    excludeDomains: request.excludeDomains?.length ? request.excludeDomains : undefined,
    publishedAfter: request.publishedAfter, publishedBefore: request.publishedBefore,
    maxResults: searchResultLimit("Keenable", request.maxResults, 50, hints),
  };
  return { query, options, hints };
}

function reportedUsage(raw: unknown): WebResponse["usage"] {
  const { data } = usageSchema.safeParse(raw);
  if (!data) return undefined;
  const { sku, amount, credits, cost } = data;
  return [
    ...(sku && amount !== undefined ? [{ name: sku, amount, unit: "sku" }] : []),
    ...(credits !== undefined ? [{ name: "credits", amount: credits, unit: "credits" }] : []),
    ...(cost ? [{ name: "total", amount: cost.amount, unit: "currency", currency: cost.currency.toUpperCase() }] : []),
  ];
}

async function sdkRequest<T>(call: Promise<T>, signal: AbortSignal): Promise<T> {
  try { return await call; }
  catch (cause) {
    signal.throwIfAborted();
    if (!(cause instanceof KeenableAPIError || cause instanceof KeenableInvalidRequestError)) throw cause;
    const status = cause instanceof KeenableAPIError ? cause.statusCode : undefined;
    const code = status === undefined || status === 400 ? "invalid_request"
      : status >= 200 && status < 300 ? "protocol" : "request_failed";
    throw Object.assign(new WebError(code, cause.message), { cause });
  }
}

export const keenableWebProvider: WebProviderDefinition = {
  id: "keenable", label: "Keenable", search: true, fetch: true, urlPatterns: ["*"],
  settings: [
    {
      kind: "secret", key: "apiKey", label: messages.apiKey, required: false, description: messages.keenableApiKeyHint,
      helpUrl: "https://docs.keenable.ai/api-keys",
    },
    {
      kind: "choice", key: "mode", label: messages.keenableMode, description: messages.keenableModeHint, default: "default", options: [
        { value: "default", label: messages.keenableDefault, description: messages.keenableDefaultHint },
        { value: "pro", label: messages.keenablePro, description: messages.keenableProHint },
        { value: "realtime", label: messages.keenableRealtime, description: messages.keenableRealtimeHint },
      ],
    },
  ],
  create({ settings }) {
    // Use only the saved key, not SDK environment defaults. Let the host handle fallback without SDK retries.
    const client = new Keenable({
      apiKey: settings.apiKey ?? "", baseUrl: "https://api.keenable.ai", clientSource: "Asterism", maxRetries: 0,
    });
    const mode: SearchOptions["mode"] = settings.mode === "pro" || settings.mode === "realtime" ? settings.mode : undefined;
    return {
      async search(request, { signal }) {
        const { query, options, hints } = searchOptions(request, mode);
        const response = await sdkRequest(client.search(query, { ...options, signal }), signal);
        const { results, warnings, ...details } = parseWebResponse("Keenable", searchEnvelope, response.raw);
        const usage = reportedUsage(details.usage);
        return {
          ...(response.requestId && { requestId: response.requestId }), ...(usage && { usage }),
          hints: [...hints, ...(warnings ?? []).map(({ code, message }) => ({ code: code || "provider_warning", message }))],
          details: [present(KeenableResponseDetails, { ...details, ...(warnings && { warnings }) })],
          documents: results.map(({ url, title, snippet, published_at: _published, ...extra }, index) => {
            const publishedAt = response.results[index]?.publishedAt;
            return { url, title, content: snippet ? [{ kind: "snippet", format: "text", text: snippet }] : [],
              ...(publishedAt && { dates: [{ kind: "published", value: publishedAt }] }), details: [present(KeenableDocumentDetails, extra)] };
          }),
        };
      },
      async fetch(request, { signal }) {
        const response = await sdkRequest(client.fetch([request.url], { maxChars: request.maxCharacters, signal }), signal);
        const { results, ...details } = parseWebResponse("Keenable", fetchEnvelope, response.raw);
        const page = response.results[0];
        if (page?.error !== undefined) {
          const { status, code, message, error } = parseWebResponse("Keenable", pageErrorSchema, page.error);
          throw new WebError("request_failed",
            `Keenable could not retrieve the page${status ? ` (HTTP ${status})` : ""}: ${message || error || code || "Page request failed."}`, status);
        }
        if (!page?.content.trim()) throw new WebError("request_failed", "Keenable returned no page body for this URL.");
        const { content: _content, url: _url, title: _title, author: _author, published_at: _published, ...extra } = results[0];
        const image = webUrlSchema.safeParse(page.image), favicon = webUrlSchema.safeParse(page.favicon);
        const usage = reportedUsage(page.usage);
        return {
          ...(response.requestId && { requestId: response.requestId }), ...(usage && { usage }),
          hints: request.query ? [{ code: "unsupported_parameter", parameter: "query",
            message: "Keenable does not provide focused excerpts alongside the page body." }] : [],
          details: [present(KeenableResponseDetails, details)],
          documents: [{
            url: parseWebResponse("Keenable", webUrlSchema, page.url), ...(page.title && { title: page.title }),
            ...(page.author && { author: page.author }),
            ...(page.publishedAt && { dates: [{ kind: "published", value: page.publishedAt }] }),
            ...(image.success && { image: image.data }), ...(favicon.success && { favicon: favicon.data }),
            content: [{ kind: "body", format: "markdown", text: page.content, ...(page.truncated && { truncated: true }) }],
            details: [present(KeenableDocumentDetails, extra)],
          }],
        };
      },
    };
  },
};
