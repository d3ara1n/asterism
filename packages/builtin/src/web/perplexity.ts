import { z } from "zod";
import Perplexity, { APIError, type SearchCreateParams } from "@perplexity-ai/perplexity_ai";
import { jsonSchema, present, webUrlSchema, type WebDocument, type WebHint, type WebResponse, type WebSearchRequest } from "@asterism-app/sdk/contracts";
import { WebError, type WebProviderDefinition } from "@asterism-app/sdk/runtime";
import { builtin } from "@asterism-app/builtin-api/contracts";
import { webMessages as messages } from "../messages/web.ts";
import { exclusiveDomains, monthFirstDate, searchDate, searchResultLimit } from "./search-options.ts";
import { parseWebResponse } from "./response.ts";

const resultSchema = z.object({
  url: webUrlSchema, title: z.string(), snippet: z.string(), date: z.string().nullish(), last_updated: z.string().nullish(),
}).catchall(jsonSchema);
const responseSchema = z.object({ id: z.string(), results: z.array(resultSchema) }).catchall(jsonSchema);
const contextMetadataSchema = z.object({
  title: z.string().nullish(), author: z.string().nullish(),
  published_date: z.string().nullish(), last_modified: z.string().nullish(),
  source_url: z.string().nullish(),
}).catchall(jsonSchema);
const contextResultSchema = z.object({
  url: webUrlSchema, markdown: z.string().nullish(), highlights: z.string().nullish(),
  metadata: contextMetadataSchema.nullish(),
  status: z.object({ type: z.string(), status_code: z.number().int().nullish(), message: z.string().nullish() }).catchall(jsonSchema),
}).catchall(jsonSchema);
const contextResponseSchema = z.object({
  request_id: z.string(),
  results: z.array(contextResultSchema),
  usage: z.object({
    fetched_urls: z.number(),
    cost: z.object({ currency: z.string(), total_cost: z.number() }),
  }).catchall(jsonSchema).optional(),
}).catchall(jsonSchema);
export const PerplexityDocumentDetails = builtin.data("web.perplexity.document", z.object({}).catchall(jsonSchema));
export const PerplexityResponseDetails = builtin.data("web.perplexity.response", z.object({}).catchall(jsonSchema));

type PerplexitySearchType = "web" | "fast";

export function perplexitySearchOptions(request: WebSearchRequest, searchType: PerplexitySearchType = "web") {
  const hints: WebHint[] = [];
  const { includes, excludes } = exclusiveDomains("Perplexity", request, hints);
  const options: SearchCreateParams = {
    query: request.query, search_type: searchType, max_results: searchResultLimit("Perplexity", request.maxResults, 20, hints),
    search_domain_filter: includes ?? excludes?.map(domain => `-${domain}`),
    search_language_filter: request.language ? [request.language] : undefined, country: request.region,
    search_after_date_filter: monthFirstDate(searchDate("Perplexity", request.publishedAfter, "publishedAfter", hints)),
    search_before_date_filter: monthFirstDate(searchDate("Perplexity", request.publishedBefore, "publishedBefore", hints)),
  };
  return { options, hints };
}

export function perplexityResponse(raw: unknown, hints: WebHint[] = []): WebResponse {
  const { id, results, ...details } = parseWebResponse("Perplexity", responseSchema, raw);
  return { requestId: id, hints, details: [present(PerplexityResponseDetails, details)],
    documents: results.map(({ url, title, snippet, date, last_updated, ...extra }) => ({
      url, title, content: [{ kind: "snippet" as const, format: "text" as const, text: snippet }],
      dates: [...(date ? [{ kind: "published" as const, value: date }] : []),
        ...(last_updated ? [{ kind: "modified" as const, value: last_updated }] : [])],
      details: [present(PerplexityDocumentDetails, extra)],
    })),
  };
}

export function perplexityContextResponse(raw: unknown): WebResponse {
  const { request_id, results, usage, ...details } = parseWebResponse("Perplexity", contextResponseSchema, raw);
  const page = results[0];
  if (!page) throw new WebError("request_failed", "Perplexity returned no page result for this URL.");
  if (page.status.type !== "ok") {
    const status = page.status.status_code ?? undefined;
    const reason = page.status.message || page.status.type;
    throw new WebError(page.status.type === "invalid_url" ? "invalid_request" : "request_failed",
      `Perplexity could not retrieve the page${status ? ` (HTTP ${status})` : ""}: ${reason}`,
      status != null && status >= 400 ? status : undefined);
  }
  if (!page.markdown?.trim()) throw new WebError("request_failed", "Perplexity returned no page body for this URL.");
  const { url, markdown, highlights, metadata, ...extra } = page;
  const content: WebDocument["content"] = [{ kind: "body", format: "markdown", text: markdown }];
  if (highlights?.trim()) content.push({ kind: "excerpt", format: "markdown", text: highlights });
  const dates = [
    ...(metadata?.published_date ? [{ kind: "published" as const, value: metadata.published_date }] : []),
    ...(metadata?.last_modified ? [{ kind: "modified" as const, value: metadata.last_modified }] : []),
  ];
  return {
    requestId: request_id, hints: [],
    ...(usage && { usage: [{ name: "total", amount: usage.cost.total_cost, unit: "currency", currency: usage.cost.currency.toUpperCase() }] }),
    details: [present(PerplexityResponseDetails, { ...details, ...(usage && { usage }) })],
    documents: [{
      url, content,
      ...(metadata?.title && { title: metadata.title }),
      ...(metadata?.author && { author: metadata.author }),
      ...(dates.length > 0 && { dates }),
      details: [present(PerplexityDocumentDetails, { ...extra, ...(metadata && { metadata }) })],
    }],
  };
}

async function perplexityRequest<T>(call: Promise<T>): Promise<T> {
  try { return await call; }
  catch (cause) {
    // SDK cancellation and connection errors have no HTTP status and retain their identity.
    if (!(cause instanceof APIError) || cause.status === undefined) throw cause;
    const details = cause.error ? ` Details: ${JSON.stringify(cause.error)}` : "";
    const error = new WebError(cause.status === 400 || cause.status === 422 ? "invalid_request" : "request_failed",
      `Perplexity request failed (HTTP ${cause.status}): ${cause.message}${details}`);
    error.cause = cause;
    throw error;
  }
}

export const perplexityWebProvider: WebProviderDefinition = {
  id: "perplexity", label: "Perplexity", iconId: "perplexity", search: true, fetch: true, urlPatterns: ["*"],
  settings: [
    { kind: "secret", key: "apiKey", label: messages.apiKey, required: true, helpUrl: "https://www.perplexity.ai/account/api/keys" },
    { kind: "choice", key: "searchType", label: messages.perplexitySearchType, description: messages.perplexitySearchTypeHint, default: "web", options: [
      { value: "web", label: messages.perplexityWeb, description: messages.perplexityWebHint },
      { value: "fast", label: messages.perplexityFast, description: messages.perplexityFastHint },
    ] },
  ],
  create({ settings }) {
    const client = new Perplexity({ apiKey: settings.apiKey!, baseURL: "https://api.perplexity.ai" });
    const searchType: PerplexitySearchType = settings.searchType === "fast" ? "fast" : "web";
    return {
      async search(request, { signal }) {
        const { options, hints } = perplexitySearchOptions(request, searchType);
        return perplexityResponse(await perplexityRequest(client.search.create(options, { signal })), hints);
      },
      async fetch(request, { signal }) {
        const raw = await perplexityRequest(client.context.create({
          urls: [request.url],
          formats: request.query ? ["markdown", "highlights"] : ["markdown"],
          ...(request.query && { highlights: { query: request.query } }),
        }, { signal }));
        return perplexityContextResponse(raw);
      },
    };
  },
};
