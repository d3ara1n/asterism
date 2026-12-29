import { defineMessages, pluginNamespace } from "@asterism-app/sdk/contracts";

export const toolsMessages = pluginNamespace("asterism.builtin").messages("en", defineMessages({
  elapsed: { id: "conversation.tools.elapsed", defaultMessage: "{seconds}s" },
  timedOut: { id: "conversation.tools.timedOut", defaultMessage: "Timed out" },
  toolCallDetails: {
    id: "conversation.tools.callDetails",
    defaultMessage: "Call details",
  },
  toolResultDetails: {
    id: "conversation.tools.resultDetails",
    defaultMessage: "Result details",
  },
  toolModelDetails: {
    id: "conversation.tools.modelDetails",
    defaultMessage: "Model projection",
  },
}));
