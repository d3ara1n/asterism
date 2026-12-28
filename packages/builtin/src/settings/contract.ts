import { z } from "zod";
import { defineMessages } from "@asterism-app/sdk/contracts";
import { agentInputModeSchema, builtin } from "@asterism-app/builtin-api/contracts";
import { paradigmConfigurationSchema } from "../configuration/contract.ts";
import { defaultParadigmConfiguration } from "../configuration/state.ts";

const savedTextSchema = z.object({
  id: z.string(),
  name: z.string().min(1),
  content: z.string().min(1),
});
export type SavedText = z.infer<typeof savedTextSchema>;

export const executionIndicators = ["composer", "underline", "orbit", "breath"] as const;
export type ExecutionIndicator = typeof executionIndicators[number];

export const settingsMessages = builtin.messages("en", defineMessages({
  streaming: { id: "settings.streaming", defaultMessage: "Streaming previews" },
  conversation: { id: "settings.conversation", defaultMessage: "Conversation" },
  conversationSummary: { id: "settings.conversationSummary", defaultMessage: "Choose when to send messages and how to display tool calls, execution indicators and streaming previews" },
  executionIndicator: { id: "settings.executionIndicator", defaultMessage: "Execution indicator" },
  executionIndicatorHint: { id: "settings.executionIndicatorHint", defaultMessage: "Choose how to show that the Agent is still working while you read earlier messages." },
  composer: { id: "settings.indicator.composer", defaultMessage: "Composer light" },
  underline: { id: "settings.indicator.underline", defaultMessage: "Underline" },
  orbit: { id: "settings.indicator.orbit", defaultMessage: "Orbit" },
  breath: { id: "settings.indicator.breath", defaultMessage: "Breathing glow" },
  messageInput: { id: "settings.messageInput", defaultMessage: "Message input" },
  inputPrediction: { id: "settings.inputPrediction", defaultMessage: "Predict my next message" },
  inputPredictionHint: { id: "settings.inputPredictionHint", defaultMessage: "When the message box is empty after a reply, ask the conversation model for a prediction. This uses extra tokens. Press Enter to send or Tab to edit." },
  runningSendMode: { id: "settings.runningSendMode", defaultMessage: "Send while the agent is running" },
  toolCalls: { id: "settings.toolCalls", defaultMessage: "Tool calls" },
  callDetails: { id: "settings.callDetails", defaultMessage: "Show call details" },
  loading: { id: "settings.loading", defaultMessage: "Loading settings…" },
  invalid: { id: "settings.invalid", defaultMessage: "Saved settings could not be read. Default values are shown." },
  saveFailed: { id: "settings.saveFailed", defaultMessage: "Settings could not be saved. Try again." },
  retry: { id: "settings.retry", defaultMessage: "Try again" },
  missing: { id: "settings.missing", defaultMessage: "This configuration no longer exists. Reload settings." },
  idTaken: { id: "settings.idTaken", defaultMessage: "This ID is already used. Choose another." },
  builtinRemoval: { id: "settings.builtinRemoval", defaultMessage: "Built-in configurations cannot be deleted. Disable them instead." },
  agentUnavailable: { id: "settings.agentUnavailable", defaultMessage: "Agent unavailable" },
  builtinId: { id: "settings.builtinId", defaultMessage: "Built-in configuration IDs cannot be changed." },
  autoExpand: { id: "settings.autoExpand", defaultMessage: "Automatically expand streaming content" },
  autoCollapse: { id: "settings.autoCollapse", defaultMessage: "Automatically collapse when streaming finishes" },
}));

/** Managed configuration for the built-in plugin; page layout is independent of the storage contract. */
export const BuiltinSettings = builtin.config(z.object({
  runningSendMode: agentInputModeSchema,
  inputPrediction: z.boolean(),
  executionIndicator: z.enum(executionIndicators),
  showCallDetails: z.boolean().default(true),
  autoExpand: z.boolean().default(true), autoCollapse: z.boolean().default(true),
  paradigm: paradigmConfigurationSchema.default(defaultParadigmConfiguration),
  savedText: z.array(savedTextSchema).default([]),
}), {
  runningSendMode: "follow", inputPrediction: true, executionIndicator: "orbit",
  showCallDetails: true, autoExpand: true, autoCollapse: true, paradigm: defaultParadigmConfiguration, savedText: [],
});
