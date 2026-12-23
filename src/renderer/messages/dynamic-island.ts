import { defineMessages, pluginNamespace } from "@asterism-app/sdk/contracts";

export const dynamicIslandMessages = pluginNamespace("asterism.host").messages("en", defineMessages({
  drag: { id: "dynamicIsland.drag", defaultMessage: "Drag sideways to move or up to stow" },
  restore: { id: "dynamicIsland.restore", defaultMessage: "Show Compact View" },
  previous: { id: "dynamicIsland.previous", defaultMessage: "Previous resource" },
  next: { id: "dynamicIsland.next", defaultMessage: "Next resource" },
  unread: { id: "dynamicIsland.unread", defaultMessage: "{count, plural, one {# other resource has unread notifications} other {# other resources have unread notifications}}" },
  open: { id: "dynamicIsland.open", defaultMessage: "Open in workbench" },
  idle: { id: "dynamicIsland.idle", defaultMessage: "Idle" },
  unavailable: { id: "dynamicIsland.unavailable", defaultMessage: "Resource unavailable" },
}));
