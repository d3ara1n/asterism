import { defineMessages } from "@asterism-app/sdk/contracts";
import { builtin } from "@asterism-app/builtin-api/contracts";

export const contextRecallMessages = builtin.messages("en", defineMessages({
  attachment: { id: "tools.recall.attachment", defaultMessage: "Recall attachment" },
}));
