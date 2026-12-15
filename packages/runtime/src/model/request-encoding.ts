import { wrapLanguageModel, type LanguageModelMiddleware } from "ai";
import type { ThinkingLevel } from "@asterism-app/sdk/contracts";
import { ModelFailure } from "./contract.ts";
import { compatibility, type CompatibilityTarget, type ThinkingMappings } from "./compatibility.ts";

export type LanguageModelV4 = Parameters<NonNullable<LanguageModelMiddleware["wrapStream"]>>[0]["model"];
type CallOptions = Parameters<NonNullable<LanguageModelMiddleware["wrapStream"]>>[0]["params"];
export type RequestPrompt = CallOptions["prompt"];
type PromptProjection = { prompt: RequestPrompt; encode: (body: Body) => void };
export type Body = Record<string, unknown>;
/** Protocols own serialized field names and explicit reasoning mappings; null leaves reasoning at its default. */
export type RequestEncoder = (body: Body, level: ThinkingLevel | null, maxOutputTokens: number | undefined) => void;

export function requestObject(value: unknown): Body {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new ModelFailure("protocol_encoding", "The request encoder received an invalid request object.");
  return value as Body;
}

/** Modify only the named effort field; retain summaries, structured output, and other parameters in the same object. */
export function setEffort(body: Body, field: string, effort: string | null) {
  const values = body[field] === undefined ? {} : { ...requestObject(body[field]) };
  if (effort === null) delete values.effort;
  else values.effort = effort;
  if (Object.keys(values).length) body[field] = values;
  else delete body[field];
}

/** Explicit mappings win; off maps to "none" and other levels pass through unchanged unless the protocol renames them. */
export function mappedEffort(level: ThinkingLevel, mappings: ThinkingMappings, rename: Partial<Record<ThinkingLevel, string>> = {}): string | null {
  const custom = mappings.levels[level];
  if (custom !== undefined) return custom;
  return level === "off" ? "none" : rename[level] ?? level;
}

/**
 * Preserves explicit sampling values and applies protocol mappings after SDK serialization.
 * Protocols may project prompt parts that the SDK would otherwise erase or flatten.
 * Protocols that fully encode reasoning can omit it from SDK options to avoid model-name mode substitutions.
 * Each call independently captures options and transport without shared mutable state linking concurrent requests.
 */
export function withRequestEncoding(target: CompatibilityTarget, createModel: (transport: typeof fetch) => LanguageModelV4, transport: typeof fetch, encode: RequestEncoder,
  { forwardReasoning = true, projectPrompt }: { forwardReasoning?: boolean; projectPrompt?: (prompt: RequestPrompt) => PromptProjection | null } = {}) {
  const rawExtra = compatibility(target).value<Body>("extraBody");
  const extra = rawExtra && Object.keys(rawExtra).length > 0 ? rawExtra : undefined;
  const project = (params: CallOptions) => {
    const level = params.reasoning === undefined || params.reasoning === "provider-default" ? null
      : params.reasoning === "none" ? "off" : params.reasoning;
    const projection = projectPrompt?.(params.prompt);
    if (!extra && !projection && level === null && params.temperature === undefined && params.topP === undefined && params.maxOutputTokens === undefined) return null;
    const wireFetch: typeof fetch = (url, init) => {
      if (typeof init?.body !== "string")
        throw new ModelFailure("protocol_encoding", "The request encoder requires a serialized request body.");
      const body = requestObject(JSON.parse(init.body));
      if (extra) {
        for (const key of Object.keys(extra)) {
          if (Object.hasOwn(body, key)) throw new ModelFailure("configuration", `Extra request field "${key}" conflicts with the encoded request.`);
        }
      }
      // SDK model-name heuristics may drop or clamp configured values; endpoint acceptance belongs to the service.
      if (params.temperature !== undefined) body.temperature = params.temperature;
      if (params.topP !== undefined) body.top_p = params.topP;
      const request = extra ? { ...body, ...extra } : body;
      encode(request, level, params.maxOutputTokens);
      projection?.encode(request);
      return transport(url, { ...init, body: JSON.stringify(request) });
    };
    return { model: createModel(wireFetch), params: { ...params, prompt: projection?.prompt ?? params.prompt,
      reasoning: forwardReasoning ? params.reasoning : undefined } };
  };
  return wrapLanguageModel({ model: createModel(transport), middleware: {
    specificationVersion: "v4",
    wrapStream: ({ params, doStream }) => {
      const target = project(params);
      return target ? target.model.doStream(target.params) : doStream();
    },
    wrapGenerate: ({ params, doGenerate }) => {
      const target = project(params);
      return target ? target.model.doGenerate(target.params) : doGenerate();
    },
  } });
}
