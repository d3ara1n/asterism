import type { ModelCredential } from "@asterism-app/sdk/contracts";
import { ModelFailure } from "../model/contract.ts";
import { encodeRequest, ProviderTransportError } from "../model/provider.ts";
import { invalidResponse } from "../model/protocols/stream.ts";
import { parseObject, post, readEvents } from "../model/transport.ts";
import type { ModelProvider, ProviderModel, TestError } from "../shared/configuration.ts";
import { applicationUserAgent } from "../shared/application.ts";

export interface ProbeInput { provider: ModelProvider; model: ProviderModel; credential: ModelCredential; signal: AbortSignal }
export type ConnectionProbe = (input: ProbeInput) => Promise<void>;

/** Connectivity checks share the protocol encoder but never enable tools or reasoning. */
export async function runConnectionProbe(input: ProbeInput, transport: typeof fetch = fetch): Promise<void> {
  const { provider, model, credential, signal } = input;
  const encoded = encodeRequest({
    settings: { provider, model, thinking: null }, system: { blocks: [] }, userAgent: applicationUserAgent,
    messages: [{ kind: "input", parts: [{ kind: "text", text: "Reply with OK." }] }], tools: [],
  }, credential, "probe");
  const receipt = { response: null };
  const response = await post(encoded, transport, signal, receipt);
  if (encoded.request.stream) {
    // OAuth Responses requires streaming. Text alone is not a successful inference.
    let completed = false;
    await readEvents(response, receipt, (event, name) => {
      if (name === "error" || event.error != null || event.type === "error" || event.type === "response.failed" || event.type === "response.incomplete")
        invalidResponse("Inference failed.");
      if (event.type === "response.completed") {
        const result = event.response;
        if (!result || typeof result !== "object" || ("error" in result && result.error != null)
          || ("status" in result && result.status !== "completed")) invalidResponse("Inference did not complete.");
        completed = true;
      }
    });
    if (!completed) invalidResponse("Inference did not complete.");
  } else if (!encoded.protocol.probeSucceeded(parseObject(await response.text()))) {
    invalidResponse("The endpoint did not return a valid completion.");
  }
}

/** Raw provider error bodies and request details may contain credentials; return only fixed categories and copy. */
export function classifyProbeError(error: unknown): { error: TestError; message: string } {
  if (error instanceof ProviderTransportError) return { error: "configuration", message: error.message };
  if (error instanceof ModelFailure) {
    const code = error.details?.httpStatus;
    if (code === 401 || code === 403) return { error: "authentication", message: "Authentication failed. Check the connection credential." };
    if (code === 404) return { error: "model_unavailable", message: "The endpoint or model was not found." };
    if (code === 429) return { error: "rate_limit", message: "The provider rate limit or quota was reached." };
    if (code && code >= 500) return { error: "server", message: "The provider reported a server error." };
    if (code) return { error: "protocol", message: "The provider rejected this protocol or model configuration." };
    if (error.code !== "provider_error") return { error: "protocol", message: "The response does not match the selected protocol." };
  }
  return { error: "network", message: "The request could not be completed. Check the endpoint and network connection." };
}
