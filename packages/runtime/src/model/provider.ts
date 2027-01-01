import type { ModelCredential } from "@asterism-app/sdk/contracts";
import type { ModelProviderInput } from "../shared/configuration.ts";
import { ModelFailure, type ModelInput, type ModelValidationInput } from "./contract.ts";
import { compatibility } from "./compatibility.ts";
import { compactionFailure } from "./compaction.ts";
import { providerDiagnostics } from "./provider-failure.ts";
import { projectHistory } from "./projection.ts";
import { languageModelProtocol, type LanguageModelProtocol } from "./protocols/index.ts";
import type { ProtocolRequest } from "./protocols/contract.ts";
import type { Body } from "./request-encoding.ts";
import { modelRequestHeaders } from "./request-identity.ts";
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
  const identity = modelRequestHeaders(options, input);
  if (input.maxOutputTokens !== undefined && (!Number.isSafeInteger(input.maxOutputTokens) || input.maxOutputTokens <= 0))
    throw new ModelFailure("invalid_argument", "The output token limit must be a positive safe integer.");
  const protocol = languageModelProtocol(provider.protocol);
  let checkpoint: Body[] | undefined;
  if (input.compact || input.checkpoint) {
    if (!protocol.compaction) throw compactionFailure("This protocol does not support native compaction.");
    if (input.checkpoint) {
      if (input.checkpoint.protocol !== protocol.id) throw compactionFailure("The native checkpoint belongs to another protocol.");
      checkpoint = protocol.compaction.encode(input.checkpoint);
    }
  }
  return { protocol, options, identity, checkpoint };
}

/** Header implementations can include the rejected value in a TypeError, even before a request exists. */
export function providerHeaders(protocol: LanguageModelProtocol, credential: ModelCredential) {
  try { return protocol.headers(credential); }
  catch (error) {
    if (!(error instanceof TypeError)) throw error;
    throw new ModelFailure("configuration", "The credential (****) cannot be encoded in an authentication header.");
  }
}

export interface EncodedRequest {
  diagnostics: ReturnType<typeof providerDiagnostics>;
  protocol: LanguageModelProtocol;
  request: ProtocolRequest;
  url: string;
  headers: Headers;
  body: Body;
}

/** Probes and execution use the same saved API prefix, credential, identity and protocol encoder. */
export function encodeRequest(input: ModelInput, credential: ModelCredential | null, purpose: ProtocolRequest["purpose"]): EncodedRequest {
  const { protocol, options, identity, checkpoint } = validateRequest(input);
  const { provider, model, thinking } = input.settings;
  const { temperature, topP, maxOutputTokens } = model.generation;
  const auth = provider.auth === "none" ? { kind: "none" } as const : credential;
  if (!auth || auth.kind !== provider.auth) throw new ModelFailure("missing_credential", "Provider credentials are unavailable.");
  const headers = providerHeaders(protocol, auth);
  headers.set("content-type", "application/json");
  const standalone = input.compact ? protocol.compaction?.standalone : undefined;
  const stream = !standalone && (purpose === "execution" || protocol.streamProbe?.required(auth) === true);
  if (stream) headers.set("accept", "text/event-stream");
  const request: ProtocolRequest = {
    ...input, checkpoint, purpose, stream, compatibility: options, messages: projectHistory(input),
    settings: { provider, model, thinking: purpose === "execution" && model.capabilities.reasoning ? thinking : null },
    instructions: projectSystemPrompt(input.system) || undefined,
    maxOutputTokens: input.maxOutputTokens === undefined ? maxOutputTokens ?? undefined
      : Math.min(maxOutputTokens ?? Infinity, input.maxOutputTokens),
  };
  const base = provider.baseUrl.replace(/\/+$/, "");
  let url: string, body: Body;
  if (standalone) {
    ({ url, body } = standalone(base, request));
  } else {
    url = protocol.endpoint(base);
    body = { ...options.value<Body>("extraBody"), model: model.modelId };
    if (stream) body.stream = true;
    if (temperature !== null) body.temperature = temperature;
    if (topP !== null) body.top_p = topP;
    protocol.encode(request, body, headers);
  }
  for (const [name, value] of identity) {
    if (headers.has(name)) throw new ModelFailure("configuration", `Request identity conflicts with protocol header "${name}".`);
    headers.set(name, value);
  }
  return { protocol, request, diagnostics: providerDiagnostics(auth), url, headers, body };
}
