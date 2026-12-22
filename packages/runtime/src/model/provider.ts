import type { ModelCredential } from "@asterism-app/sdk/contracts";
import type { ModelProviderInput } from "../shared/configuration.ts";
import { ModelFailure, type ModelInput, type ModelValidationInput } from "./contract.ts";
import { compatibility } from "./compatibility.ts";
import { compactionFailure } from "./compaction.ts";
import { projectHistory } from "./projection.ts";
import { languageModelProtocol, type LanguageModelProtocol } from "./protocols/index.ts";
import type { ProtocolRequest } from "./protocols/contract.ts";
import type { Body } from "./request-encoding.ts";
import { modelRequestHeaders, validateRequestIdentity } from "./request-identity.ts";
import { projectSystemPrompt } from "./system-prompt.ts";

export class ProviderTransportError extends ModelFailure {
  constructor() { super("configuration", "Authenticated connections require HTTPS, except on loopback addresses."); }
}
export function validateProviderTransport(provider: Pick<ModelProviderInput, "baseUrl" | "auth">): void {
  const endpoint = new URL(provider.baseUrl);
  const loopback = ["localhost", "[::1]", "::1"].includes(endpoint.hostname) || /^127(?:\.\d{1,3}){3}$/.test(endpoint.hostname);
  if (provider.auth !== "none" && endpoint.protocol !== "https:" && !loopback) throw new ProviderTransportError();
}

export function validateRequest(input: ModelValidationInput) {
  const { provider } = input.settings;
  validateProviderTransport(provider);
  const options = compatibility(input.settings);
  validateRequestIdentity(options, input);
  if (input.maxOutputTokens !== undefined && (!Number.isSafeInteger(input.maxOutputTokens) || input.maxOutputTokens <= 0))
    throw new ModelFailure("invalid_argument", "The output token limit must be a positive safe integer.");
  const protocol = languageModelProtocol(provider.protocol);
  if (input.compact || input.checkpoint) {
    if (!protocol.compaction) throw compactionFailure("This protocol does not support native compaction.");
    if (input.checkpoint) {
      if (input.checkpoint.protocol !== protocol.id) throw compactionFailure("The native checkpoint belongs to another protocol.");
      protocol.compaction.validate(input.checkpoint);
    }
  }
  return { protocol, options };
}

export interface EncodedRequest {
  protocol: LanguageModelProtocol;
  request: ProtocolRequest;
  url: string;
  headers: Headers;
  body: Body;
}

/** Probes and execution use the same saved API prefix, credential, identity and protocol encoder. */
export function encodeRequest(input: ModelInput, credential: ModelCredential | null, purpose: ProtocolRequest["purpose"]): EncodedRequest {
  const { protocol, options } = validateRequest(input);
  const { provider, model, thinking } = input.settings;
  const { temperature, topP, maxOutputTokens } = model.generation;
  const auth = provider.auth === "none" ? { kind: "none" } as const : credential;
  if (!auth || auth.kind !== provider.auth) throw new ModelFailure("missing_credential", "Provider credentials are unavailable.");
  const headers = protocol.headers(auth);
  headers.set("content-type", "application/json");
  const stream = purpose === "execution" || (auth.kind === "oauth" && protocol.id === "openai-responses");
  if (stream) headers.set("accept", "text/event-stream");
  const request: ProtocolRequest = {
    ...input, purpose, stream, compatibility: options, messages: projectHistory(input, options),
    settings: { provider, model, thinking: purpose === "execution" && model.capabilities.reasoning ? thinking : null },
    instructions: projectSystemPrompt(input.system) || undefined,
    maxOutputTokens: input.maxOutputTokens === undefined ? maxOutputTokens ?? undefined
      : Math.min(maxOutputTokens ?? Infinity, input.maxOutputTokens),
  };
  const extra = options.value<Body>("extraBody");
  const body: Body = { ...extra, model: model.modelId };
  if (stream) body.stream = true;
  if (temperature !== null) body.temperature = temperature;
  if (topP !== null) body.top_p = topP;
  protocol.encode(request, body, headers);
  modelRequestHeaders(options, input).forEach((value, name) => headers.set(name, value));
  const base = provider.baseUrl.replace(/\/+$/, "");
  return { protocol, request, url: protocol.endpoint(base), headers, body };
}
