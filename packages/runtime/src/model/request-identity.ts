import { randomUUID } from "node:crypto";
import type { ModelRequestIdentity } from "@asterism-app/sdk/contracts";
import type { Compatibility } from "./compatibility.ts";
import { ModelFailure } from "./contract.ts";

/** Merge explicit overrides before checking final transmitted values; endpoint and model names do not enable behavior. */
export function modelRequestHeaders(options: Compatibility, identity: ModelRequestIdentity = {}): Headers {
  const userAgent = options.value<{ userAgent: string }>("customUserAgent")?.userAgent ?? identity.userAgent;
  const affinityHeader = options.value<{ header: string }>("affinityHeader")?.header;
  for (const [name, value] of [["User-Agent", userAgent], ["Conversation ID", identity.conversationId]] as const) {
    if (value !== undefined && (typeof value !== "string" || !value.trim() || !/^[\x20-\x7e]+$/u.test(value)))
      throw new ModelFailure("invalid_argument", `${name} must be a non-empty printable ASCII header value.`);
  }
  // Without an owning conversation the temporary affinity ID belongs only to this call.
  const headers = new Headers();
  if (userAgent !== undefined) headers.set("user-agent", userAgent);
  if (affinityHeader !== undefined) headers.set(affinityHeader, identity.conversationId ?? randomUUID());
  return headers;
}
