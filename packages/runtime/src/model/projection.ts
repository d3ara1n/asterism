import { createHash } from "node:crypto";
import type { ModelPart } from "@asterism-app/sdk/contracts";
import { modelScope } from "../shared/model.ts";
import type { ModelInput, ResolvedModelItem } from "./contract.ts";
import { languageModelProtocol } from "./protocols/index.ts";

function portableCallId(seed: string): string {
  return `call_${createHash("sha256").update(seed).digest("hex").slice(0, 40)}`;
}
const portableId = /^[A-Za-z0-9_-]{1,64}$/u;

/** Only the target encoder interprets continuation data from a matching origin. */
export function projectHistory(input: ModelInput): ResolvedModelItem[] {
  const { settings } = input;
  const scope = modelScope(settings);
  const format = languageModelProtocol(settings.provider.protocol).continuationFormat;
  const sameOrigin = (source: { scope: string; adapter: string }) => source.adapter === format && source.scope === scope;
  const nativeIds = new Set(input.messages.flatMap(item => item.kind === "output" && sameOrigin(item)
    ? item.parts.flatMap(part => part.kind === "toolcall" ? [part.callId] : []) : []));
  const usedIds = new Set<string>();
  const calls = new Map<string, string>();
  const projected: ResolvedModelItem[] = [];
  for (const [index, item] of input.messages.entries()) {
    if (item.kind === "result") {
      projected.push({ ...item, callId: calls.get(item.callId) ?? item.callId });
      continue;
    }
    if (item.kind !== "output") { projected.push(item); continue; }
    const native = sameOrigin(item);
    const parts: ModelPart[] = [];
    for (const [partIndex, part] of item.parts.entries()) {
      if (part.kind === "thinking" && !settings.model.capabilities.reasoning) continue;
      const continuation = native ? part.continuation : {};
      if (part.kind === "toolcall") {
        // Preserve this origin's original call IDs first; transform foreign IDs only when rejected by the target format or conflicting.
        const callId = native || (portableId.test(part.callId) && !nativeIds.has(part.callId) && !usedIds.has(part.callId))
          ? part.callId : portableCallId(JSON.stringify([item.scope, item.adapter, index, partIndex, part.callId]));
        calls.set(part.callId, callId);
        usedIds.add(callId);
        parts.push({ ...part, callId, continuation });
      } else parts.push({ ...part, continuation });
    }
    if (parts.length) projected.push({ ...item, parts });
  }
  return projected;
}
