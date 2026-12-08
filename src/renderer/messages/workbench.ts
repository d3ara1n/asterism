import { defineMessages, pluginNamespace } from "@asterism-app/sdk/contracts";

export const workbenchMessages = pluginNamespace("asterism.host").messages("en", defineMessages({
  linkLegend: {
    id: "workbench.linkLegend",
    defaultMessage: "Connected objects are visible and usable. Arrows point to the recipient.",
  },
  layout: { id: "workbench.layout", defaultMessage: "Layout" },
  panels: { id: "workbench.panels", defaultMessage: "Workbench panels" },
  canvas: { id: "workbench.canvas", defaultMessage: "Canvas" },
  showCanvas: { id: "workbench.showCanvas", defaultMessage: "Show canvas" },
  hideCanvas: { id: "workbench.hideCanvas", defaultMessage: "Hide canvas" },
  arrange: { id: "workbench.arrange", defaultMessage: "Arrange" },
  arranging: { id: "workbench.arranging", defaultMessage: "Arranging…" },
  arrangeFailed: { id: "workbench.arrangeFailed", defaultMessage: "Unable to arrange the cards. Try again." },
  emptyHint: {
    id: "workbench.emptyHint",
    defaultMessage: "Use Add, or drop content here.",
  },
  dropHint: {
    id: "workbench.dropHint",
    defaultMessage: "Drop to add as resources",
  },
  syncing: {
    id: "workbench.syncing",
    defaultMessage: "Syncing workbench…",
  },
  connecting: {
    id: "workbench.connecting",
    defaultMessage: "Connecting to workbench…",
  },
  serviceUnavailable: {
    id: "workbench.serviceUnavailable",
    defaultMessage: "Task service unavailable",
  },
  loadFailed: {
    id: "workbench.loadFailed",
    defaultMessage: "Unable to load workbench",
  },
  updateFailed: {
    id: "workbench.updateFailed",
    defaultMessage: "Unable to update workbench",
  },
  staleContent: {
    id: "workbench.staleContent",
    defaultMessage: "Showing the last available content. Try again to resume making changes.",
  },
}));
