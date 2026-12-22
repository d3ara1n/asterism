import { z } from "zod";
import { defineMessages, jsonSchema, languageModelProtocolIds, pluginNamespace, thinkingLevels, type Json, type ThinkingLevel, type UiText } from "@asterism-app/sdk/contracts";
import type { ModelProviderInput } from "./configuration.ts";
import { modelCompatibilityMessages as messages } from "./model-compatibility-messages.ts";

const thinkingMessages = pluginNamespace("asterism.host").messages("en", defineMessages({
  off: { id: "common.thinking.off", defaultMessage: "Off" },
  minimal: { id: "common.thinking.minimal", defaultMessage: "Minimal" },
  low: { id: "common.thinking.low", defaultMessage: "Low" },
  medium: { id: "common.thinking.medium", defaultMessage: "Medium" },
  high: { id: "common.thinking.high", defaultMessage: "High" },
  xhigh: { id: "common.thinking.extraHigh", defaultMessage: "Extra high" },
  max: { id: "common.thinking.maximum", defaultMessage: "Maximum" },
}));
const thinkingLabels = {
  off: thinkingMessages.off, minimal: thinkingMessages.minimal, low: thinkingMessages.low,
  medium: thinkingMessages.medium, high: thinkingMessages.high, xhigh: thinkingMessages.xhigh,
  max: thinkingMessages.max,
};

type CompatibilityCopy = { title: UiText; description: UiText };

/** Application-predefined declaration catalog; parameters and display share a source and request projection interprets behavior by id. */
export type ModelCompatibilityDefinition = {
  id: string;
  copy: CompatibilityCopy;
  /** User reference only; not used for automatic enablement, addition restrictions, or runtime matching. */
  appliesTo: {
    protocols: readonly ModelProviderInput["protocol"][];
    endpoints?: readonly string[];
  };
} & (
  | { kind: "tag"; schema: z.ZodUndefined }
  | { kind: "options"; schema: z.ZodType<Json>; initialValue: Json }
);

const fieldCopy = z.registry<CompatibilityCopy>();

/** Resolve display metadata for the form without changing validation or saved values. */
export function modelCompatibilityForm(definition: Extract<ModelCompatibilityDefinition, { kind: "options" }>, text: (value: UiText) => string): Json {
  const form = z.toJSONSchema(definition.schema, {
    io: "input",
    override: ({ zodSchema, jsonSchema: field }) => {
      const copy = fieldCopy.get(zodSchema);
      if (copy) {
        field.title = text(copy.title);
        field.description = text(copy.description);
      }
    },
  });
  return jsonSchema.parse({ ...form, title: text(definition.copy.title), description: text(definition.copy.description) });
}

const activeThinkingLevels = thinkingLevels.filter(level => level !== "off");
const customThinkingLevelsSchema = z.strictObject(Object.fromEntries(thinkingLevels.map(level => [
  level, z.string().trim().min(1).nullable().optional().register(fieldCopy, {
    title: thinkingLabels[level], description: messages.thinkingLevel,
  }),
]))) as z.ZodObject<{ [Level in ThinkingLevel]: z.ZodOptional<z.ZodNullable<z.ZodString>> }>;
const customThinkingBudgetsSchema = z.strictObject(Object.fromEntries(activeThinkingLevels.map(level => [
  level, z.number().int().positive().optional().register(fieldCopy, {
    title: thinkingLabels[level], description: messages.thinkingBudget,
  }),
]))) as z.ZodObject<{ [Level in Exclude<ThinkingLevel, "off">]: z.ZodOptional<z.ZodNumber> }>;

export type CustomThinkingLevels = z.infer<typeof customThinkingLevelsSchema>;
export type CustomThinkingBudgets = z.infer<typeof customThinkingBudgetsSchema>;

const chatRequestSchema = z.strictObject({
  systemRole: z.enum(["system", "developer"]).optional().register(fieldCopy, {
    title: messages.chatRole, description: messages.chatRoleDescription,
  }),
  maxTokensField: z.enum(["max_tokens", "max_completion_tokens"]).optional().register(fieldCopy, {
    title: messages.chatLimit, description: messages.chatLimitDescription,
  }),
});
export type ChatRequest = z.infer<typeof chatRequestSchema>;

const chatReasoningSchema = z.strictObject({
  control: z.enum(["reasoning_effort", "enable_thinking", "chat_template_kwargs.enable_thinking"]).optional().register(fieldCopy, {
    title: messages.chatControl, description: messages.chatControlDescription,
  }),
  content: z.enum(["reasoning_content", "reasoning"]).optional().register(fieldCopy, {
    title: messages.chatContent, description: messages.chatContentDescription,
  }),
  replay: z.boolean().optional().register(fieldCopy, {
    title: messages.chatReplay, description: messages.chatReplayDescription,
  }),
});
export type ChatReasoning = z.infer<typeof chatReasoningSchema>;

// These fields belong to the protocol even when absent from an individual request.
const reservedBodyFields = new Set([
  "model", "messages", "input", "instructions", "system", "tools", "tool_choice", "functions", "function_call",
  "stream", "stream_options", "store", "previous_response_id", "conversation", "include", "prompt", "prompt_cache_key",
  "temperature", "top_p", "max_tokens", "max_completion_tokens", "max_output_tokens",
  "reasoning", "reasoning_effort", "thinking", "output_config", "cache_control", "compaction",
]);
const extraBodySchema = z.record(z.string().min(1).refine(key => !reservedBodyFields.has(key),
  "Extra fields cannot set protocol-managed request parameters."), jsonSchema);

const reservedAffinityHeaders = new Set([
  "authorization", "proxy-authorization", "x-api-key", "cookie", "user-agent",
  "host", "content-type", "content-length", "transfer-encoding", "connection", "keep-alive", "te", "upgrade", "accept", "accept-encoding",
]);

export const modelCompatibilityDefinitions: readonly ModelCompatibilityDefinition[] = [
  {
    id: "extraBody",
    kind: "options",
    copy: { title: messages.extraBody, description: messages.extraBodyDescription },
    initialValue: {},
    appliesTo: { protocols: languageModelProtocolIds },
    schema: extraBodySchema,
  },
  {
    id: "customThinkingLevels",
    kind: "options",
    copy: { title: messages.thinkingLevels, description: messages.thinkingLevelsDescription },
    initialValue: {},
    appliesTo: { protocols: languageModelProtocolIds },
    schema: customThinkingLevelsSchema,
  },
  {
    id: "customThinkingBudgets",
    kind: "options",
    copy: { title: messages.thinkingBudgets, description: messages.thinkingBudgetsDescription },
    initialValue: {},
    appliesTo: { protocols: ["anthropic"] },
    schema: customThinkingBudgetsSchema,
  },
  {
    id: "messagesPromptCaching",
    kind: "tag",
    copy: { title: messages.promptCaching, description: messages.promptCachingDescription },
    appliesTo: { protocols: ["anthropic"] },
    schema: z.undefined(),
  },
  {
    id: "customUserAgent",
    kind: "options",
    copy: { title: messages.customUserAgent, description: messages.customUserAgentDescription },
    initialValue: { userAgent: "" },
    appliesTo: { protocols: languageModelProtocolIds },
    schema: z.strictObject({
      userAgent: z.string().trim().min(1).regex(/^[\x20-\x7e]+$/u).register(fieldCopy, {
        title: "User-Agent", description: messages.userAgent,
      }),
    }),
  },
  {
    id: "affinityHeader",
    kind: "options",
    copy: { title: messages.affinityHeader, description: messages.affinityHeaderDescription },
    initialValue: { header: "" },
    appliesTo: { protocols: languageModelProtocolIds },
    schema: z.strictObject({
      header: z.string().trim().min(1).regex(/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/u)
        .refine(name => !reservedAffinityHeaders.has(name.toLowerCase()), "Header name cannot override a reserved transport or authentication header.")
        .register(fieldCopy, {
          title: messages.affinityHeaderName, description: messages.affinityHeaderNameDescription,
        }),
    }),
  },
  {
    id: "systemMessageInMessages",
    kind: "options",
    initialValue: { role: "developer" },
    copy: { title: messages.systemMessageInMessages, description: messages.systemMessageInMessagesDescription },
    appliesTo: { protocols: ["openai-responses"] },
    schema: z.strictObject({
      role: z.enum(["developer", "system"]).register(fieldCopy, {
        title: messages.promptRole, description: messages.promptRoleDescription,
      }),
    }),
  },
  {
    id: "chatRequest",
    kind: "options",
    copy: { title: messages.chatRequest, description: messages.chatRequestDescription },
    initialValue: {},
    appliesTo: { protocols: ["openai-chat"] },
    schema: chatRequestSchema,
  },
  {
    id: "chatReasoning",
    kind: "options",
    copy: { title: messages.chatReasoning, description: messages.chatReasoningDescription },
    initialValue: {},
    appliesTo: { protocols: ["openai-chat"] },
    schema: chatReasoningSchema,
  },
  {
    id: "responsesReasoning",
    kind: "options",
    copy: { title: messages.responsesReasoning, description: messages.responsesReasoningDescription },
    initialValue: {},
    appliesTo: { protocols: ["openai-responses"] },
    schema: z.strictObject({
      content: z.enum(["array", "object"]).optional().register(fieldCopy, {
        title: messages.reasoningContent, description: messages.reasoningContentDescription,
      }),
      encryptedContent: z.boolean().optional().register(fieldCopy, {
        title: messages.encryptedReasoning, description: messages.encryptedReasoningDescription,
      }),
      summary: z.boolean().optional().register(fieldCopy, {
        title: messages.reasoningSummary, description: messages.reasoningSummaryDescription,
      }),
      requireInputSummary: z.boolean().optional().register(fieldCopy, {
        title: messages.reasoningInputSummary, description: messages.reasoningInputSummaryDescription,
      }),
      preserveInputId: z.boolean().optional().register(fieldCopy, {
        title: messages.reasoningInputId, description: messages.reasoningInputIdDescription,
      }),
      requireInputStatus: z.boolean().optional().register(fieldCopy, {
        title: messages.reasoningInputStatus, description: messages.reasoningInputStatusDescription,
      }),
    }),
  },
  {
    id: "responsesAdjacentToolResults",
    kind: "tag",
    copy: { title: messages.adjacentResults, description: messages.adjacentResultsDescription },
    appliesTo: { protocols: ["openai-responses"] },
    schema: z.undefined(),
  },
  {
    id: "responsesOmitStoredItems",
    kind: "tag",
    copy: { title: messages.responsesOmitStoredItems, description: messages.responsesOmitStoredItemsDescription },
    appliesTo: { protocols: ["openai-responses"] },
    schema: z.undefined(),
  },
  {
    id: "responsesOmitPromptCacheKey",
    kind: "tag",
    copy: { title: messages.responsesOmitPromptCacheKey, description: messages.responsesOmitPromptCacheKeyDescription },
    appliesTo: { protocols: ["openai-responses"] },
    schema: z.undefined(),
  },
  {
    id: "responsesWrapFreeformTools",
    kind: "tag",
    copy: { title: messages.responsesWrapFreeformTools, description: messages.responsesWrapFreeformToolsDescription },
    appliesTo: { protocols: ["openai-responses"] },
    schema: z.undefined(),
  },
  {
    id: "toolFilesAsUserMessage",
    kind: "tag",
    copy: { title: messages.toolFilesAsUserMessage, description: messages.toolFilesAsUserMessageDescription },
    appliesTo: { protocols: ["openai-chat"] },
    schema: z.undefined(),
  },
];

export function modelCompatibilityDefinition(id: string): ModelCompatibilityDefinition | undefined {
  return modelCompatibilityDefinitions.find(definition => definition.id === id);
}

export type ModelCompatibility = { id: string } | { id: string; value: Json };
const entrySchema = z.strictObject({ id: z.string().min(1), value: jsonSchema.optional() }).transform<ModelCompatibility>((entry, context) => {
  const definition = modelCompatibilityDefinition(entry.id);
  if (!definition) {
    context.addIssue({ code: "custom", path: ["id"], message: "Unknown model compatibility setting." });
    return z.NEVER;
  }
  const parsed = definition.schema.safeParse(entry.value);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) context.addIssue({ code: "custom", path: ["value", ...issue.path], message: issue.message });
    return z.NEVER;
  }
  return parsed.data === undefined ? { id: entry.id } : { id: entry.id, value: parsed.data };
});

/** Each layer saves explicit entries only; protocols do not block saves and duplicate ids within a layer are forbidden. */
export const modelCompatibilitySchema = z.array(entrySchema).superRefine((entries, context) => {
  const ids = new Set<string>();
  entries.forEach((entry, index) => {
    if (ids.has(entry.id)) context.addIssue({ code: "custom", path: [index, "id"], message: "Duplicate model compatibility setting." });
    ids.add(entry.id);
  });
});

/** Shared by requests and presentation: merge by id with whole model entries taking precedence; omitted parameters do not inherit from providers. */
export function mergeModelCompatibility(
  provider: readonly ModelCompatibility[], model: readonly ModelCompatibility[],
): ModelCompatibility[] {
  return [...new Map([...provider, ...model].map(entry => [entry.id, entry])).values()];
}
