import { z } from "zod";
import { compactionFailure, invalidCompactionOutput } from "../compaction.ts";
import { randomUUID } from "node:crypto";
import { createOpenAI, openai } from "@ai-sdk/openai";
import { ModelFailure, type ModelEvent } from "../contract.ts";
import { compatibility, thinkingMappings, type CompatibilityTarget } from "../compatibility.ts";
import { mappedEffort, setEffort, withRequestEncoding } from "../request-encoding.ts";
import { bearerHeaders, namespaced, pickNative, type LanguageModelProtocol, type ProviderOptions } from "./contract.ts";
import { inlineBase64, projectInlineFiles } from "./inline-file-projection.ts";
import { withResponsesInput } from "./responses-input.ts";

const compactionPayload = z.object({ itemId: z.string().regex(/\S/), encryptedContent: z.string().regex(/\S/) });
const nativeKeys = ["itemId", "reasoningEncryptedContent", "phase"] as const;
const nativeFreeform = (target: CompatibilityTarget) => !compatibility(target).has("responsesWrapFreeformTools");

// Inline video is a content part, distinct from the SDK's reference-only video_read protocol.
// Remove this projection when the SDK emits input_video for user and tool attachments regardless of model ID.
const inlineVideo: Parameters<typeof projectInlineFiles>[1] = part => {
  if (!part.mediaType.startsWith("video/")) return;
  return { type: "input_video", video_url: `data:${part.mediaType};base64,${inlineBase64(part.data.data)}` };
};

/** Endpoint field conventions declared by compatibility packs; defaults follow the OpenAI Responses API. */
function responsesFields(target: CompatibilityTarget) {
  const entries = compatibility(target);
  const reasoning = entries.value<{ content?: "array" | "object"; encryptedContent?: boolean; summary?: boolean;
    requireInputSummary?: boolean; preserveInputId?: boolean; requireInputStatus?: boolean }>("responsesReasoning") ?? {};
  return {
    systemRole: entries.value<{ role: "developer" | "system" }>("systemMessageInMessages")?.role,
    reasoningContent: reasoning.content ?? "array",
    encryptedContent: reasoning.encryptedContent ?? true,
    reasoningSummary: reasoning.summary ?? true,
    requireInputSummary: reasoning.requireInputSummary ?? false,
    preserveInputId: reasoning.preserveInputId ?? false,
    requireInputStatus: reasoning.requireInputStatus ?? false,
    adjacentToolResults: entries.has("responsesAdjacentToolResults"),
    omitStoredItems: entries.has("responsesOmitStoredItems"),
    omitPromptCacheKey: entries.has("responsesOmitPromptCacheKey"),
  };
}

/** Responses delivers full reasoning text and summaries as separate raw events per reasoning item; SDK reasoning parts merge them. */
function decoder() {
  const items = new Map<number, { partId: string; itemId: string; summaryIndex: number | null; hasSummary: boolean }>();
  return function* decode(raw: Record<string, unknown>): Iterable<ModelEvent> {
    if (raw.type === "response.output_item.added" || raw.type === "response.output_item.done") {
      const item = raw.item as Record<string, unknown> | undefined;
      if (item?.type !== "reasoning") return;
      if (typeof item.id !== "string" || !Number.isInteger(raw.output_index) || (raw.output_index as number) < 0)
        throw new ModelFailure("protocol", "The provider returned an invalid reasoning item.");
      const index = raw.output_index as number;
      if (raw.type === "response.output_item.added") {
        if (items.has(index)) throw new ModelFailure("protocol", "The provider started a duplicate reasoning item.");
        const partId = `thinking:${item.id}`;
        items.set(index, { partId, itemId: item.id, summaryIndex: null, hasSummary: false });
        yield { type: "part.start", part: { id: partId, kind: "thinking" } };
      } else {
        const thinking = items.get(index);
        if (!thinking) throw new ModelFailure("protocol", "The provider ended an inactive reasoning item.");
        const continuation = pickNative({
          itemId: thinking.itemId,
          ...(typeof item.encrypted_content === "string" ? { reasoningEncryptedContent: item.encrypted_content } : {}),
        }, nativeKeys);
        yield { type: "part.end", partId: thinking.partId, continuation };
        items.delete(index);
      }
      return;
    }
    const summary = raw.type === "response.reasoning_summary_text.delta";
    if (!summary && raw.type !== "response.reasoning_text.delta") return;
    if (typeof raw.item_id !== "string" || typeof raw.delta !== "string" || !Number.isInteger(raw.output_index))
      throw new ModelFailure("protocol", "The provider returned an invalid reasoning delta.");
    const thinking = items.get(raw.output_index as number);
    if (!thinking) throw new ModelFailure("protocol", "The provider updated an inactive reasoning item.");
    if (summary) {
      const index = typeof raw.summary_index === "number" ? raw.summary_index : 0;
      if (thinking.hasSummary && thinking.summaryIndex !== index)
        yield { type: "part.delta", partId: thinking.partId, delta: "\n\n", channel: "summary" };
      thinking.summaryIndex = index;
      thinking.hasSummary ||= raw.delta.length > 0;
    }
    yield { type: "part.delta", partId: thinking.partId, delta: raw.delta, ...(summary ? { channel: "summary" as const } : {}) };
  };
}

export const openaiResponses: LanguageModelProtocol = {
  id: "openai-responses",
  continuationFormat: "openai-responses/1",
  sdkReasoning: false,
  toolResultFiles: () => "content",
  nativeFreeformTool: target => nativeFreeform(target) ? declaration => openai.tools.customTool({ description: declaration.description }) : undefined,
  createModel(target, connection) {
    const fields = responsesFields(target);
    const mappings = thinkingMappings(target);
    const responses = (fetch: typeof connection.fetch) => createOpenAI({ ...connection, fetch }).responses(target.model.modelId);
    return withRequestEncoding(target,
      transport => withResponsesInput(responses, transport, fields),
      connection.fetch,
      (body, level) => { if (level !== null) setEffort(body, "reasoning", mappedEffort(level, mappings)); },
      { projectPrompt: prompt => projectInlineFiles(prompt, inlineVideo, inlineVideo, "responses") },
    );
  },
  callOptions(target, request) {
    const fields = responsesFields(target);
    if (request.purpose === "probe") {
      return { providerOptions: { openai: {
        store: false,
        ...(!fields.omitPromptCacheKey ? { promptCacheKey: randomUUID() } : {}),
      } } };
    }
    const reasoning = target.model.capabilities.reasoning;
    return {
      ...(fields.systemRole ? { system: request.system } : {}),
      providerOptions: { openai: {
        // Explicit false matters too: otherwise the SDK automatically requests encrypted reasoning by model name.
        ...(request.compact ? { compactionTrigger: true } : {}),
        store: false, forceReasoning: reasoning, passThroughUnsupportedFiles: true,
        ...(!fields.omitPromptCacheKey && request.conversationId !== undefined ? { promptCacheKey: request.conversationId } : {}),
        ...(reasoning && fields.encryptedContent ? { include: ["reasoning.encrypted_content"] } : {}),
        ...(reasoning && fields.reasoningSummary ? { reasoningSummary: "auto" } : {}),
        ...(fields.systemRole ? { systemMessageMode: fields.systemRole }
          : request.system !== undefined ? { instructions: request.system } : {}),
        ...(request.reasoning ? { reasoningEffort: request.reasoning } : {}),
      } },
    };
  },
  capture: metadata => pickNative(namespaced(metadata, "openai"), nativeKeys),
  restore: value => pickNative(value, nativeKeys),
  replay(part, native, target) {
    const options: ProviderOptions = Object.keys(native).length ? { openai: native } : {};
    // The reasoning encoder pairs summaries with encrypted items; summaries are never sent as reasoning text.
    if (part.kind === "thinking") options.asterism = { summary: part.summary };
    if (part.kind === "toolcall" && part.input.kind === "freeform" && nativeFreeform(target)) options.asterism = { freeform: true };
    return options;
  },
  replaysThinking: (part, native) => Boolean(part.text || part.summary || typeof native.reasoningEncryptedContent === "string"),
  compaction: {
    replay(checkpoint) {
      const payload = compactionPayload.safeParse(checkpoint.payload);
      if (!payload.success) throw compactionFailure("The Responses checkpoint is invalid.");
      return { role: "assistant", content: [{ type: "custom", kind: "openai.compaction", providerOptions: { openai: payload.data } }] };
    },
    decoder() {
      let item: unknown;
      let count = 0;
      return {
        observe(part) {
          if (part.type === "custom" && part.kind === "openai.compaction") {
            item = part.providerMetadata?.openai;
            count++;
          }
        },
        finish(event) {
          const payload = compactionPayload.safeParse(item);
          // The SDK reports a completed response with a function call as tool-calls. Raw reasons describe incomplete responses.
          const completed = event.reason === "stop" || (event.reason === "tool-calls" && event.rawFinishReason == null);
          if (!completed || count !== 1 || !payload.success)
            throw invalidCompactionOutput("Responses did not return one complete encrypted compaction item.", event);
          return { kind: "native", protocol: "openai-responses", payload: payload.data };
        },
      };
    },
  },
  decoder,
  failureEvent: raw => raw.type === "response.failed",
  meter: () => ({
    observe(part, usage, thinking) {
      if (part.type === "raw" && part.rawValue && typeof part.rawValue === "object") {
        const raw = part.rawValue as Record<string, unknown>;
        if ((raw.type === "response.reasoning_text.delta" || raw.type === "response.reasoning_summary_text.delta") && typeof raw.delta === "string")
          thinking(raw.delta);
      }
      return usage;
    },
  }),
  discoveryHeaders: bearerHeaders,
};
