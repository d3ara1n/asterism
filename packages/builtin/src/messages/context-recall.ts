import { defineMessages } from "@asterism-app/sdk/contracts";
import { builtin } from "@asterism-app/builtin-api/contracts";

export const contextRecallMessages = builtin.messages("en", defineMessages({
  title: { id: "tools.recall.title", defaultMessage: "Recall context" },
  exchange: { id: "tools.recall.exchange", defaultMessage: "Recall tool call" },
  attachment: { id: "tools.recall.attachment", defaultMessage: "Recall attachment" },
  originalCall: { id: "tools.recall.originalCall", defaultMessage: "Original call" },
  recordedResult: { id: "tools.recall.recordedResult", defaultMessage: "Recorded result" },
}));
