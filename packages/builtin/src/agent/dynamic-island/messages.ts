import { defineMessages, pluginNamespace } from "@asterism-app/sdk/contracts";

export const islandMessages = pluginNamespace("asterism.builtin").messages("en", defineMessages({
  steer: { id: "agent.island.steer", defaultMessage: "Add to this turn…" },
  follow: { id: "agent.island.follow", defaultMessage: "Queue a follow-up…" },
  queued: { id: "agent.island.queued", defaultMessage: "Queued" },
  stopped: { id: "agent.island.stopped", defaultMessage: "Stopped" },
  limited: { id: "agent.island.limited", defaultMessage: "Limit reached" },
  writing: { id: "agent.island.writing", defaultMessage: "Writing" },
  remaining: { id: "agent.island.remaining", defaultMessage: "{count} more" },
  attention: { id: "agent.island.attention", defaultMessage: "Needs your attention" },
  failed: { id: "agent.island.failed", defaultMessage: "Failed" },
  completed: { id: "agent.island.completed", defaultMessage: "Completed" },
  ready: { id: "agent.island.ready", defaultMessage: "Ready" },
  open: { id: "agent.island.open", defaultMessage: "Open in workbench" },
  sending: { id: "agent.island.sending", defaultMessage: "Sending…" },
  sendFailed: { id: "agent.island.sendFailed", defaultMessage: "Could not send the message." },
  showInput: { id: "agent.island.showInput", defaultMessage: "Show full input" },
  foldInput: { id: "agent.island.foldInput", defaultMessage: "Fold input" },
  rich: { id: "agent.island.rich", defaultMessage: "View full message in workbench" },
}));
