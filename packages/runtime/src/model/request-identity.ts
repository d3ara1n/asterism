import { randomUUID } from "node:crypto";
import type { ModelRequestIdentity } from "@asterism-app/sdk/contracts";
import type { Compatibility } from "./compatibility.ts";
import { ModelFailure } from "./contract.ts";

/** Merge explicit overrides before checking final transmitted values; endpoint and model names do not enable behavior. */
function requestIdentity(options: Compatibility, identity: ModelRequestIdentity) {
  const userAgent = options.value<{ userAgent: string }>("customUserAgent")?.userAgent ?? identity.userAgent;
  const affinityHeader = options.value<{ header: string }>("affinityHeader")?.header;
  for (const [name, value] of [["User-Agent", userAgent], ["Conversation ID", identity.conversationId]] as const) {
    if (value !== undefined && (typeof value !== "string" || !value.trim() || !/^[\x20-\x7e]+$/u.test(value)))
      throw new ModelFailure("invalid_argument", `${name} must be a non-empty printable ASCII header value.`);
  }
  return { userAgent, affinityHeader, conversationId: identity.conversationId };
}

export function validateRequestIdentity(options: Compatibility, identity: ModelRequestIdentity): void {
  requestIdentity(options, identity);
}

/** Create once per model call; without an owning conversation, the temporary ID is stable only for this call. */
export function modelRequestHeaders(options: Compatibility, identity: ModelRequestIdentity = {}): Headers {
  const { userAgent, affinityHeader, conversationId } = requestIdentity(options, identity);
  const headers = new Headers();
  if (userAgent !== undefined) headers.set("user-agent", userAgent);
  if (affinityHeader !== undefined) headers.set(affinityHeader, conversationId ?? randomUUID());
  return headers;
}
