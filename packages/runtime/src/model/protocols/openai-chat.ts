import { createOpenAI } from "@ai-sdk/openai";
import { compatibility, thinkingMappings, type CompatibilityTarget } from "../compatibility.ts";
import { mappedEffort, withRequestEncoding, type Body } from "../request-encoding.ts";
import type { ChatReasoning } from "../../shared/model-compatibility.ts";
import { bearerHeaders, type LanguageModelProtocol, type ProviderOptions } from "./contract.ts";
import { encodeThinkingSwitch, projectChatPrompt, withChatReasoning } from "./openai-chat-reasoning.ts";

const reasoningFields = (target: CompatibilityTarget) => compatibility(target).value<ChatReasoning>("chatReasoning") ?? {};

export const openaiChat: LanguageModelProtocol = {
  id: "openai-chat",
  continuationFormat: "openai-chat/1",
  sdkReasoning: true,
  toolResultFiles: target => compatibility(target).has("toolFilesAsUserMessage") ? "user-message" : "content",
  createModel(target, connection) {
    const mappings = thinkingMappings(target);
    const fields = reasoningFields(target);
    const flag = fields.control && fields.control !== "reasoning_effort" ? fields.control : undefined;
    const model = withRequestEncoding(target,
      transport => createOpenAI({ ...connection, fetch: transport }).chat(target.model.modelId),
      connection.fetch,
      (body: Body, level) => {
        if (level === null) return;
        if (flag) return encodeThinkingSwitch(body, flag, level !== "off");
        const effort = mappedEffort(level, mappings);
        if (effort === null) delete body.reasoning_effort;
        else body.reasoning_effort = effort;
      },
      { forwardReasoning: !flag, projectPrompt: prompt => projectChatPrompt(prompt, fields) },
    );
    return fields.content ? withChatReasoning(model, fields.content) : model;
  },
  callOptions(target, request): { system?: string; providerOptions: ProviderOptions } {
    if (request.purpose === "probe") return { providerOptions: {} };
    const control = reasoningFields(target).control ?? "reasoning_effort";
    return { system: request.system, providerOptions: { openai: request.reasoning && control === "reasoning_effort" ? { reasoningEffort: request.reasoning } : {} } };
  },
  capture: () => ({}),
  restore: () => ({}),
  replay: () => ({}),
  replaysThinking: (part, _native, target) => Boolean(part.text && reasoningFields(target).replay),
  discoveryHeaders: bearerHeaders,
};
