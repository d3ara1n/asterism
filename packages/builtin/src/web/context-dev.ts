import ContextDev, { APIError } from "context.dev";
import { z } from "zod";
import {
  jsonSchema,
  present,
  webUrlSchema,
  type WebDocument,
  type WebFetchRequest,
  type WebHint,
  type WebResponse,
  type WebSearchRequest,
} from "@asterism-app/sdk/contracts";
import { WebError, type WebProviderDefinition } from "@asterism-app/sdk/runtime";
import { builtin } from "@asterism-app/builtin-api/contracts";
import { webMessages as messages } from "../messages/web.ts";
import { parseWebResponse } from "./response.ts";
import { searchResultLimit } from "./search-options.ts";

const BASE_URL = "https://api.context.dev/v1";
const MAX_RESULTS = 100;
const MAX_DOMAINS = 100;

type ContextDevCountry = NonNullable<ContextDev.WebSearchParams["country"]>;
type ContextDevLanguage = Exclude<NonNullable<ContextDev.WebSearchParams["languages"]>, "all">[number];
export type ContextDevSearchContent = "highlights" | "snippets";

const SUPPORTED_COUNTRIES = new Set<string>([
  "af", "al", "dz", "as", "ad", "ao", "ai", "aq", "ag", "ar", "am", "aw", "au", "at", "az", "bs", "bh", "bd", "bb", "by",
  "be", "bz", "bj", "bm", "bt", "bo", "ba", "bw", "bv", "br", "io", "bn", "bg", "bf", "bi", "kh", "cm", "ca", "cv", "ky",
  "cf", "td", "cl", "cn", "cx", "cc", "co", "km", "cg", "cd", "ck", "cr", "ci", "hr", "cu", "cy", "cz", "dk", "dj", "dm",
  "do", "ec", "eg", "sv", "gq", "er", "ee", "et", "fk", "fo", "fj", "fi", "fr", "gf", "pf", "tf", "ga", "gm", "ge", "de",
  "gh", "gi", "gr", "gl", "gd", "gp", "gu", "gt", "gn", "gw", "gy", "ht", "hm", "va", "hn", "hk", "hu", "is", "in", "id",
  "ir", "iq", "ie", "il", "it", "jm", "jp", "jo", "kz", "ke", "ki", "kp", "kr", "kw", "kg", "la", "lv", "lb", "ls", "lr",
  "ly", "li", "lt", "lu", "mo", "mk", "mg", "mw", "my", "mv", "ml", "mt", "mh", "mq", "mr", "mu", "yt", "mx", "fm", "md",
  "mc", "mn", "ms", "ma", "mz", "mm", "na", "nr", "np", "nl", "an", "nc", "nz", "ni", "ne", "ng", "nu", "nf", "mp", "no",
  "om", "pk", "pw", "ps", "pa", "pg", "py", "pe", "ph", "pn", "pl", "pt", "pr", "qa", "re", "ro", "ru", "rw", "sh", "kn",
  "lc", "pm", "vc", "ws", "sm", "st", "sa", "sn", "rs", "sc", "sl", "sg", "sk", "si", "sb", "so", "za", "gs", "es", "lk",
  "sd", "sr", "sj", "sz", "se", "ch", "sy", "tw", "tj", "tz", "th", "tl", "tg", "tk", "to", "tt", "tn", "tr", "tm", "tc",
  "tv", "ug", "ua", "ae", "gb", "us", "um", "uy", "uz", "vu", "ve", "vn", "vg", "vi", "wf", "eh", "ye", "zm", "zw",
]);

const SUPPORTED_LANGUAGES = new Set<string>([
  "am", "ar", "az", "be", "bg", "bn", "ca", "ceb", "cs", "cy", "da", "de", "el", "en", "es", "et", "eu", "fa", "fi", "fr",
  "gu", "ha", "haw", "he", "hi", "hr", "hu", "hy", "id", "is", "it", "ja", "ka", "kk", "kn", "ko", "ku", "ky", "lo", "lt",
  "lv", "mk", "ml", "mn", "mr", "ms", "ne", "nl", "no", "or", "pa", "pl", "ps", "pt", "ro", "ru", "sk", "sl", "so", "sq",
  "sr", "sv", "sw", "ta", "te", "th", "tl", "tr", "uk", "ur", "uz", "vi", "yo", "zh",
]);

const keyMetadataSchema = z.object({
  credits_consumed: z.number(),
  credits_remaining: z.number().optional(),
}).catchall(jsonSchema);

const searchResultSchema = z.object({
  url: webUrlSchema,
  title: z.string(),
  description: z.string(),
  relevance: z.string().optional(),
  highlights: z.object({
    code: z.string(),
    highlights: z.array(z.string()).nullable(),
  }).catchall(jsonSchema).optional(),
  markdown: z.object({
    code: z.string(),
    markdown: z.string().nullable(),
  }).catchall(jsonSchema).optional(),
}).catchall(jsonSchema);

const searchResponseSchema = z.object({
  request_id: z.string().optional(),
  results: z.array(searchResultSchema),
  key_metadata: keyMetadataSchema.optional(),
  partial: z.boolean().optional(),
}).catchall(jsonSchema);

const scrapeFormatBase = {
  requested: z.boolean().optional(),
  success: z.boolean().nullable().optional(),
  error_code: z.string().optional(),
  message: z.string().optional(),
};

const scrapeMetadataSchema = z.object({
  title: z.string().nullish(),
  author: z.string().nullish(),
  publishedTime: z.string().nullish(),
  modifiedTime: z.string().nullish(),
  image: z.string().nullish(),
  favicon: z.string().nullish(),
}).catchall(jsonSchema);

const scrapeResponseSchema = z.object({
  request_id: z.string().optional(),
  url: z.string().optional(),
  markdown: z.object({ ...scrapeFormatBase, data: z.string().nullable() }).catchall(jsonSchema),
  highlights: z.object({ ...scrapeFormatBase, data: z.array(z.string()).nullable() }).catchall(jsonSchema).optional(),
  metadata: scrapeMetadataSchema.optional(),
  key_metadata: keyMetadataSchema.optional(),
  isPartial: z.boolean().optional(),
}).catchall(jsonSchema);

export const ContextDevDocumentDetails = builtin.data("web.context-dev.document", z.object({}).catchall(jsonSchema));
export const ContextDevResponseDetails = builtin.data("web.context-dev.response", z.object({}).catchall(jsonSchema));

function domainFilter(domains: readonly string[] | undefined, parameter: "includeDomains" | "excludeDomains", hints: WebHint[]) {
  if (!domains?.length) return undefined;
  if (domains.length > MAX_DOMAINS) {
    hints.push({
      code: "parameter_adjusted",
      parameter,
      message: `Context.dev accepts at most ${MAX_DOMAINS} domains in ${parameter}; the list was truncated to ${MAX_DOMAINS}.`,
    });
    return domains.slice(0, MAX_DOMAINS);
  }
  return [...domains];
}

function searchLanguage(language: string | undefined, hints: WebHint[]): ContextDevLanguage[] | undefined {
  if (!language) return undefined;
  const normalized = language.trim().toLowerCase();
  if (SUPPORTED_LANGUAGES.has(normalized)) return [normalized as ContextDevLanguage];
  const primary = normalized.split(/[-_]/u)[0];
  if (primary && SUPPORTED_LANGUAGES.has(primary)) {
    hints.push({
      code: "parameter_adjusted",
      parameter: "language",
      message: `Context.dev accepts primary language codes; language was adjusted to ${primary}.`,
    });
    return [primary as ContextDevLanguage];
  }
  hints.push({
    code: "unsupported_parameter",
    parameter: "language",
    message: `Context.dev does not support the requested language ${language}.`,
  });
  return undefined;
}

function searchCountry(region: string | undefined, hints: WebHint[]): ContextDevCountry | undefined {
  if (!region) return undefined;
  const country = region.toLowerCase();
  if (SUPPORTED_COUNTRIES.has(country)) return country as ContextDevCountry;
  hints.push({
    code: "unsupported_parameter",
    parameter: "region",
    message: `Context.dev does not support the requested region ${region}.`,
  });
  return undefined;
}

export function contextDevSearchOptions(
  request: WebSearchRequest,
  config: { hasApiKey: boolean; searchContent?: ContextDevSearchContent },
): { options: ContextDev.WebSearchParams; hints: WebHint[] } {
  const hints: WebHint[] = [];
  if (request.publishedAfter) {
    hints.push({
      code: "unsupported_parameter",
      parameter: "publishedAfter",
      message: "Context.dev does not support exact publication date lower bounds.",
    });
  }
  if (request.publishedBefore) {
    hints.push({
      code: "unsupported_parameter",
      parameter: "publishedBefore",
      message: "Context.dev does not support publication date upper bounds.",
    });
  }
  const country = searchCountry(request.region, hints);
  const languages = searchLanguage(request.language, hints);
  const includeDomains = domainFilter(request.includeDomains, "includeDomains", hints);
  const excludeDomains = domainFilter(request.excludeDomains, "excludeDomains", hints);
  const wantsHighlights = (config.searchContent ?? "highlights") === "highlights";
  const useHighlights = wantsHighlights && config.hasApiKey;
  if (wantsHighlights && !config.hasApiKey) {
    hints.push({
      code: "keyless_limitation",
      message: "Context.dev requires an API key for search highlights; returning snippets only.",
    });
  }
  const options: ContextDev.WebSearchParams = {
    query: request.query,
    numResults: searchResultLimit("Context.dev", request.maxResults, MAX_RESULTS, hints),
    ...(includeDomains && { includeDomains }),
    ...(excludeDomains && { excludeDomains }),
    ...(country && { country }),
    ...(languages && { languages }),
    // Use main-content filtering for highlight extraction without requesting full page Markdown in search results.
    ...(useHighlights && {
      highlightsOptions: { enabled: true },
      markdownOptions: { useMainContentOnly: true, shortenBase64Images: true },
    }),
  };
  return { options, hints };
}

export function contextDevScrapeOptions(
  request: WebFetchRequest,
  hasApiKey: boolean,
): { options: ContextDev.WebScrapeParams; hints: WebHint[] } {
  const hints: WebHint[] = [];
  if (request.query && !hasApiKey) {
    hints.push({
      code: "unsupported_parameter",
      parameter: "query",
      message: "Context.dev requires an API key for focused excerpts alongside the page body.",
    });
  }
  if (!hasApiKey) {
    return {
      options: { url: request.url, formats: { markdown: true } },
      hints,
    };
  }
  return {
    options: {
      url: request.url,
      formats: { markdown: true, ...(request.query && { highlights: true }) },
      ...(request.query && { highlightsParams: { query: request.query } }),
      sharedParams: { mainContentOnly: true },
      markdownParams: { inlineImages: "placeholder" },
    },
    hints,
  };
}

function reportedUsage(keyMetadata: z.infer<typeof keyMetadataSchema> | undefined): WebResponse["usage"] {
  if (!keyMetadata) return undefined;
  return [{ name: "credits", amount: keyMetadata.credits_consumed, unit: "credits" }];
}

export function contextDevSearchResponse(raw: unknown, leadingHints: WebHint[] = []): WebResponse {
  const { request_id, results, key_metadata, partial, ...details } = parseWebResponse("Context.dev", searchResponseSchema, raw);
  const hints: WebHint[] = [...leadingHints];
  if (partial) {
    hints.push({
      code: "partial_results",
      message: "Context.dev returned partial search results before the request deadline.",
    });
  }
  const usage = reportedUsage(key_metadata);
  return {
    ...(request_id && { requestId: request_id }),
    ...(usage && { usage }),
    hints,
    details: [present(ContextDevResponseDetails, {
      ...details,
      ...(key_metadata && { key_metadata }),
      ...(partial !== undefined && { partial }),
    })],
    documents: results.map(({ url, title, description, highlights, ...extra }) => {
      const content: WebDocument["content"] = [];
      if (description.trim()) content.push({ kind: "snippet", format: "text", text: description });
      if (highlights?.code === "SUCCESS" && highlights.highlights) {
        for (const text of highlights.highlights) {
          if (text.trim()) content.push({ kind: "excerpt", format: "markdown", text });
        }
      }
      return {
        url,
        ...(title && { title }),
        content,
        details: [present(ContextDevDocumentDetails, {
          ...extra,
          ...(highlights && { highlights }),
        })],
      };
    }),
  };
}

export function contextDevScrapeResponse(raw: unknown, requestedUrl: string, leadingHints: WebHint[] = []): WebResponse {
  const { request_id, url, markdown, highlights, metadata, key_metadata, isPartial, ...details } =
    parseWebResponse("Context.dev", scrapeResponseSchema, raw);
  if (markdown.success === false || !markdown.data?.trim()) {
    const reason = [markdown.error_code, markdown.message].filter(Boolean).join(": ");
    throw new WebError(
      "request_failed",
      reason ? `Context.dev could not retrieve the page: ${reason}` : "Context.dev returned no page body for this URL.",
    );
  }
  const hints: WebHint[] = [...leadingHints];
  if (highlights?.requested && highlights.success === false) {
    const reason = [highlights.error_code, highlights.message].filter(Boolean).join(": ") || "Highlight extraction failed.";
    hints.push({ code: "content_unavailable", message: `Context.dev could not extract focused excerpts: ${reason}` });
  }
  if (isPartial) {
    hints.push({
      code: "partial_results",
      message: "Context.dev returned partial scrape outputs; some requested outputs were unavailable.",
    });
  }
  const content: WebDocument["content"] = [{ kind: "body", format: "markdown", text: markdown.data }];
  if (highlights?.success && highlights.data) {
    for (const text of highlights.data) {
      if (text.trim()) content.push({ kind: "excerpt", format: "markdown", text });
    }
  }
  const finalUrl = webUrlSchema.safeParse(url);
  const dates = [
    ...(metadata?.publishedTime ? [{ kind: "published" as const, value: metadata.publishedTime }] : []),
    ...(metadata?.modifiedTime ? [{ kind: "modified" as const, value: metadata.modifiedTime }] : []),
  ];
  const media: { image?: string; favicon?: string } = {};
  const extraMetadata = metadata ? { ...metadata } : undefined;
  for (const key of ["image", "favicon"] as const) {
    const value = metadata?.[key];
    if (value != null && webUrlSchema.safeParse(value).success) {
      media[key] = value;
      if (extraMetadata) delete extraMetadata[key];
    }
  }
  const usage = reportedUsage(key_metadata);
  return {
    ...(request_id && { requestId: request_id }),
    ...(usage && { usage }),
    hints,
    details: [present(ContextDevResponseDetails, {
      ...details,
      ...(key_metadata && { key_metadata }),
      ...(isPartial !== undefined && { isPartial }),
    })],
    documents: [{
      url: finalUrl.success ? finalUrl.data : requestedUrl,
      ...(metadata?.title && { title: metadata.title }),
      ...(metadata?.author && { author: metadata.author }),
      ...(dates.length > 0 && { dates }),
      ...media,
      content,
      details: [present(ContextDevDocumentDetails, {
        ...(extraMetadata && { metadata: extraMetadata }),
        ...(highlights && { highlights }),
      })],
    }],
  };
}

async function contextDevRequest<T>(call: Promise<T>, signal: AbortSignal): Promise<T> {
  try { return await call; }
  catch (cause) {
    signal.throwIfAborted();
    // SDK cancellation and connection errors have no HTTP status and retain their identity.
    if (!(cause instanceof APIError) || cause.status === undefined) throw cause;
    const details = cause.error ? ` Details: ${JSON.stringify(cause.error)}` : "";
    const error = new WebError(
      cause.status === 400 || cause.status === 422 ? "invalid_request" : "request_failed",
      `Context.dev request failed (HTTP ${cause.status}): ${cause.message}${details}`,
    );
    error.cause = cause;
    throw error;
  }
}

export const contextDevWebProvider: WebProviderDefinition = {
  id: "context-dev",
  label: "Context.dev",
  search: true,
  fetch: true,
  urlPatterns: ["*"],
  settings: [
    {
      kind: "secret",
      key: "apiKey",
      label: messages.apiKey,
      required: false,
      description: messages.contextDevApiKeyHint,
      helpUrl: "https://context.dev",
    },
    {
      kind: "choice",
      key: "searchContent",
      label: messages.contextDevSearchContent,
      description: messages.contextDevSearchContentHint,
      default: "highlights",
      options: [
        { value: "highlights", label: messages.contextDevHighlights, description: messages.contextDevHighlightsHint },
        { value: "snippets", label: messages.contextDevSnippets, description: messages.contextDevSnippetsHint },
      ],
    },
  ],
  create({ settings }) {
    const apiKey = settings.apiKey?.trim() || undefined;
    // Do not inherit SDK environment defaults; let the host handle retries and fallback.
    const client = new ContextDev({
      apiKey: apiKey ?? "",
      baseURL: BASE_URL,
      maxRetries: 0,
      ...(apiKey === undefined && { defaultHeaders: { Authorization: null } }),
    });
    const searchContent: ContextDevSearchContent = settings.searchContent === "snippets" ? "snippets" : "highlights";
    const hasApiKey = apiKey !== undefined;
    return {
      async search(request, { signal }) {
        const { options, hints } = contextDevSearchOptions(request, { hasApiKey, searchContent });
        return contextDevSearchResponse(
          await contextDevRequest(client.web.search(options, { signal }), signal),
          hints,
        );
      },
      async fetch(request, { signal }) {
        const { options, hints } = contextDevScrapeOptions(request, hasApiKey);
        return contextDevScrapeResponse(
          await contextDevRequest(client.web.scrape(options, { signal }), signal),
          request.url,
          hints,
        );
      },
    };
  },
};
