import { z } from "zod";
import { defineMessages } from "@asterism-app/sdk/contracts";
import { builtin } from "@asterism-app/builtin-api/contracts";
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
  toolCallView: { id: "settings.toolCallView", defaultMessage: "Tool call view" },
  toolCallViewSummary: { id: "settings.toolCallViewSummary", defaultMessage: "Choose which details appear in tool calls and how streaming previews behave" },
  visibleContent: { id: "settings.visibleContent", defaultMessage: "Visible content" },
  callDetails: { id: "settings.callDetails", defaultMessage: "Call details" },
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
  showCallDetails: z.boolean().default(true),
  autoExpand: z.boolean().default(true), autoCollapse: z.boolean().default(true),
  paradigm: paradigmConfigurationSchema.default(defaultParadigmConfiguration),
  savedText: z.array(savedTextSchema).default([]),
}), { showCallDetails: true, autoExpand: true, autoCollapse: true, paradigm: defaultParadigmConfiguration, savedText: [] });
