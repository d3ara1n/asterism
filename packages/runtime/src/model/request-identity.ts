import { randomUUID } from "node:crypto";
import type { ModelRequestIdentity } from "@asterism-app/sdk/contracts";
import { mergeModelCompatibility } from "../shared/model-compatibility.ts";
import type { ModelProviderInput, ProviderModel } from "../shared/configuration.ts";
import { ModelFailure } from "./contract.ts";

type Target = { provider: Pick<ModelProviderInput, "compatibility">; model: Pick<ProviderModel, "compatibility"> };

/** Merge explicit overrides before checking final transmitted values; endpoint and model names do not enable behavior. */
function requestIdentity(target: Target, identity: ModelRequestIdentity) {
  const entries = mergeModelCompatibility(target.provider.compatibility, target.model.compatibility);
  const custom = entries.find(entry => entry.id === "customUserAgent");
  const userAgent = custom && "value" in custom
    ? (custom.value as { userAgent: string }).userAgent : identity.userAgent;
  const affinity = entries.find(entry => entry.id === "affinityHeader");
  const affinityHeader = affinity && "value" in affinity
    ? (affinity.value as { header: string }).header : undefined;
  for (const [name, value] of [["User-Agent", userAgent], ["Conversation ID", identity.conversationId]] as const) {
    if (value !== undefined && (typeof value !== "string" || !value.trim() || !/^[\x20-\x7e]+$/u.test(value)))
      throw new ModelFailure("invalid_argument", `${name} must be a non-empty printable ASCII header value.`);
  }
  return { userAgent, affinityHeader, conversationId: identity.conversationId };
}

export function validateRequestIdentity(target: Target, identity: ModelRequestIdentity): void {
  requestIdentity(target, identity);
}

/** Create once per model call; without an owning conversation, the temporary ID is stable only for this call. */
export function modelRequestHeaders(target: Target, identity: ModelRequestIdentity = {}): Headers {
  const { userAgent, affinityHeader, conversationId } = requestIdentity(target, identity);
  const headers = new Headers();
  if (userAgent !== undefined) headers.set("user-agent", userAgent);
  if (affinityHeader !== undefined) headers.set(affinityHeader, conversationId ?? randomUUID());
  return headers;
}
