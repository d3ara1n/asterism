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

export const settingsMessages = builtin.messages("en", defineMessages({
  streaming: { id: "settings.streaming", defaultMessage: "Streaming previews" },
  conversation: { id: "settings.conversation", defaultMessage: "Conversation" },
  conversationSummary: { id: "settings.conversationSummary", defaultMessage: "Choose when to send messages and how to display tool calls and streaming previews" },
  messageInput: { id: "settings.messageInput", defaultMessage: "Message input" },
  inputPrediction: { id: "settings.inputPrediction", defaultMessage: "Predict my next message" },
  inputPredictionHint: { id: "settings.inputPredictionHint", defaultMessage: "When the message box is empty after a reply, ask the conversation model for a prediction. This uses extra tokens. Press Enter to send or Tab to edit." },
  dynamicIsland: { id: "settings.dynamicIsland", defaultMessage: "Dynamic Island" },
  islandSummaries: { id: "settings.islandSummaries", defaultMessage: "Show reply summaries in Compact View" },
  islandSummariesHint: { id: "settings.islandSummariesHint", defaultMessage: "When Dynamic Island is on, send the text of each completed Agent reply to the Utility model for a one-line summary. This uses extra tokens." },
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
  islandSummaries: z.boolean(),
  showCallDetails: z.boolean().default(true),
  autoExpand: z.boolean().default(true), autoCollapse: z.boolean().default(true),
  paradigm: paradigmConfigurationSchema.default(defaultParadigmConfiguration),
  savedText: z.array(savedTextSchema).default([]),
}), { runningSendMode: "follow", inputPrediction: true, islandSummaries: false, showCallDetails: true, autoExpand: true, autoCollapse: true, paradigm: defaultParadigmConfiguration, savedText: [] });
