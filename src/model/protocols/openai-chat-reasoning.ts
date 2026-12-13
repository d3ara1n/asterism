import { wrapLanguageModel } from "ai";
import type { ChatReasoning } from "../../shared/model-compatibility.ts";
import { ModelFailure } from "../contract.ts";
import { requestObject, type Body, type LanguageModelV4, type RequestPrompt } from "../request-encoding.ts";
import type { ProviderPart } from "./contract.ts";
import { projectChatFiles } from "./openai-chat-files.ts";

export function encodeThinkingSwitch(body: Body, control: "enable_thinking" | "chat_template_kwargs.enable_thinking", enabled: boolean) {
  const nested = control === "chat_template_kwargs.enable_thinking";
  let owner: Body;
  if (!nested) {
    owner = body;
  } else if (body.chat_template_kwargs === undefined) {
    owner = {};
  } else if (body.chat_template_kwargs && typeof body.chat_template_kwargs === "object" && !Array.isArray(body.chat_template_kwargs)) {
    owner = body.chat_template_kwargs as Body;
  } else {
    throw new ModelFailure("configuration", "Extra request field \"chat_template_kwargs\" must be a JSON object.");
  }
  if (Object.hasOwn(owner, "enable_thinking")) throw new ModelFailure("configuration", `The request already sets ${control}.`);
  delete body.reasoning_effort;
  if (nested) body.chat_template_kwargs = { ...owner, enable_thinking: enabled };
  else body.enable_thinking = enabled;
}

/** The SDK serializes one assistant message per prompt message but omits reasoning parts. */
export function projectChatPrompt(prompt: RequestPrompt, fields: ChatReasoning) {
  const files = projectChatFiles(prompt);
  if (!fields.replay) return files;
  const thoughts = prompt.filter(message => message.role === "assistant").map(message =>
    message.content.filter(part => part.type === "reasoning").map(part => part.text).join(""));
  if (!thoughts.some(Boolean)) return files;
  return { prompt: files?.prompt ?? prompt, encode(body: Body) {
    files?.encode(body);
    const assistants = Array.isArray(body.messages) ? body.messages.map(requestObject).filter(message => message.role === "assistant") : [];
    if (assistants.length !== thoughts.length)
      throw new ModelFailure("protocol_encoding", "The Chat Completions encoder did not preserve assistant messages.");
    for (const [index, text] of thoughts.entries()) {
      if (text) assistants[index]![fields.content ?? "reasoning_content"] = text;
    }
  } };
}

/** Decode extension deltas before SDK metering and stream consumption. Each request owns its open block. */
export function withChatReasoning(model: LanguageModelV4, field: NonNullable<ChatReasoning["content"]>) {
  return wrapLanguageModel({ model, middleware: {
    specificationVersion: "v4",
    wrapStream: async ({ doStream }) => {
      const result = await doStream();
      let open: string | undefined;
      let index = 0;
      return { ...result, stream: result.stream.pipeThrough(new TransformStream<ProviderPart, ProviderPart>({
        transform(part, controller) {
          if (part.type === "raw") {
            const raw = part.rawValue as { choices?: { delta?: Record<string, unknown> }[] } | null;
            const text = raw?.choices?.[0]?.delta?.[field];
            if (text != null && typeof text !== "string") throw new ModelFailure("protocol", `Expected text in Chat ${field}.`);
            if (text) {
              if (!open) {
                open = `chat-${index++}`;
                controller.enqueue({ type: "reasoning-start", id: open });
              }
              controller.enqueue({ type: "reasoning-delta", id: open, delta: text });
            }
          }
          if (open && (part.type === "text-start" || part.type === "text-delta" || part.type === "tool-input-start"
            || part.type === "tool-call" || part.type === "finish" || part.type === "error")) {
            controller.enqueue({ type: "reasoning-end", id: open });
            open = undefined;
          }
          controller.enqueue(part);
        },
        flush(controller) {
          if (open) {
            controller.enqueue({ type: "reasoning-end", id: open });
            open = undefined;
          }
        },
      })) };
    },
  } });
}
