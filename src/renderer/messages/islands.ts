import { defineMessages, pluginNamespace } from "@asterism-app/sdk/contracts";

export const islandsMessages = pluginNamespace("asterism.host").messages("en", defineMessages({
  navigation: { id: "islands.navigation", defaultMessage: "Open islands" },
  all: { id: "islands.all", defaultMessage: "All open islands" },
  search: { id: "islands.search", defaultMessage: "Search islands" },
  closeIsland: { id: "islands.close", defaultMessage: "Close {name}" },
  unsaved: { id: "islands.unsaved", defaultMessage: "Unsaved changes" },
  alreadyOpen: { id: "islands.alreadyOpen", defaultMessage: "Already open in another island" },
  actions: { id: "islands.actions", defaultMessage: "Island actions" },
  size: { id: "islands.size", defaultMessage: "Island size" },
  sizeSmall: { id: "islands.sizeSmall", defaultMessage: "Small" },
  sizeMedium: { id: "islands.sizeMedium", defaultMessage: "Medium" },
  sizeLarge: { id: "islands.sizeLarge", defaultMessage: "Large" },
  restoreSize: { id: "islands.restoreSize", defaultMessage: "Restore default size" },
  moveLeft: { id: "islands.moveLeft", defaultMessage: "Swap with left island" },
  moveRight: { id: "islands.moveRight", defaultMessage: "Swap with right island" },
}));
