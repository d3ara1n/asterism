import { defineMessages } from "@asterism-app/sdk/contracts";
import { builtin } from "@asterism-app/builtin-api/contracts";

export const reactorMessages = builtin.messages("en", defineMessages({
  title: { id: "reactor.title", defaultMessage: "Reactor" },
  empty: { id: "reactor.empty", defaultMessage: "Connect this Reactor to an event source or send it a message to start a run." },
  settings: { id: "reactor.settings", defaultMessage: "Reactor settings" },
  concurrency: { id: "reactor.concurrency", defaultMessage: "Maximum concurrent runs" },
  save: { id: "reactor.save", defaultMessage: "Save" },
  state: { id: "reactor.state", defaultMessage: "{state, select, queued {Queued} running {Running} completed {Completed} failed {Failed} cancelled {Cancelled} other {Interrupted}}" },
  back: { id: "reactor.back", defaultMessage: "Back to runs" },
  today: { id: "reactor.today", defaultMessage: "Today" },
  yesterday: { id: "reactor.yesterday", defaultMessage: "Yesterday" },
  tools: { id: "reactor.tools", defaultMessage: "Tools: {tools}" },
  cancel: { id: "reactor.cancel", defaultMessage: "Cancel run" },
  cancelConfirm: { id: "reactor.cancelConfirm", defaultMessage: "Cancel this run? It cannot resume. Recorded work is kept." },
  unavailable: { id: "reactor.unavailable", defaultMessage: "This run is not on the current timeline." },
  ended: { id: "reactor.ended", defaultMessage: "Run ended" },
  links: { id: "reactor.links", defaultMessage: "Run links changed" },
  interrupted: { id: "reactor.interrupted", defaultMessage: "This Reactor has unfinished runs. Closing it stops them and keeps their history." },
}));
