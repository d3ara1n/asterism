import type { ModelCredential } from "@asterism-app/sdk/contracts";
import type { Body } from "../model/request-encoding.ts";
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
  let result: Body | undefined;
  const stream = encoded.protocol.streamProbe;
  if (encoded.request.stream && stream) {
    await readEvents(response, {}, (event, name) => {
      if (name === "error" || event.type === "error" || event.error != null) invalidResponse("Inference failed.");
      const terminal = stream.response(event);
      if (terminal) {
        if (result) invalidResponse("Received multiple terminal responses.");
        result = terminal;
      }
    });
  } else result = parseObject(await response.text());
  if (!result || !encoded.protocol.probeSucceeded(result)) {
    invalidResponse("The endpoint did not return a valid completion.");
  }
}

/** Raw provider error bodies and request details may contain credentials; return only fixed categories and copy. */
export function classifyProbeError(error: unknown): { error: TestError; message: string } {
  if (error instanceof ProviderTransportError) return { error: "configuration", message: error.message };
  if (error instanceof ModelFailure) {
    if (error.code === "configuration") return { error: "configuration", message: "Check the connection and model compatibility settings." };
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
