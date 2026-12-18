import { defineMessages } from "@asterism-app/sdk/contracts";
import { builtin } from "@asterism-app/builtin-api/contracts";

export const askpassMessages = builtin.messages("en", defineMessages({
  title: { id: "askpass.title", defaultMessage: "sudo needs authentication" },
  command: { id: "askpass.command", defaultMessage: "Shell command" },
  password: { id: "askpass.password", defaultMessage: "System password" },
  cancel: { id: "askpass.cancel", defaultMessage: "Cancel" },
  confirm: { id: "askpass.confirm", defaultMessage: "Authenticate" },
}));
