import { defineMessages, pluginNamespace } from "@asterism-app/sdk/contracts";

export const islandsMessages = pluginNamespace("asterism.host").messages("en", defineMessages({
  navigation: { id: "islands.navigation", defaultMessage: "Open islands" },
  all: { id: "islands.all", defaultMessage: "All open islands" },
  search: { id: "islands.search", defaultMessage: "Search islands" },
  closeIsland: { id: "islands.close", defaultMessage: "Close {name}" },
  closeOthers: { id: "islands.closeOthers", defaultMessage: "Close other islands" },
  closeRight: { id: "islands.closeRight", defaultMessage: "Close islands to the right" },
  goToOpener: { id: "islands.goToOpener", defaultMessage: "Go to the island that opened it" },
  locateCard: { id: "islands.locateCard", defaultMessage: "Locate card on canvas" },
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
