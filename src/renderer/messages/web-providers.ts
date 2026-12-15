import { defineMessages, pluginNamespace } from "@asterism-app/sdk/contracts";

export const webProviderMessages = pluginNamespace("asterism.host").messages("en", defineMessages({
  title: { id: "webProviders.title", defaultMessage: "Web providers" },
  hint: { id: "webProviders.hint", defaultMessage: "Providers are tried in order. A fetch tries only providers matching the URL; on failure, the next eligible provider is tried." },
  reorder: { id: "webProviders.reorder", defaultMessage: "Drag to reorder {provider}" },
  moveUp: { id: "webProviders.moveUp", defaultMessage: "Move {provider} up" },
  moveDown: { id: "webProviders.moveDown", defaultMessage: "Move {provider} down" },
  enableProvider: { id: "webProviders.enableProvider", defaultMessage: "Enable {provider}" },
  edit: { id: "webProviders.edit", defaultMessage: "Web provider" },
  add: { id: "webProviders.add", defaultMessage: "Add web provider" },
  empty: { id: "webProviders.empty", defaultMessage: "Add a provider to search and retrieve web content." },
  pickerHint: { id: "webProviders.pickerHint", defaultMessage: "Choose a service. Each service can be added once." },
  added: { id: "webProviders.added", defaultMessage: "Added" },
  search: { id: "webProviders.search", defaultMessage: "Search" },
  fetch: { id: "webProviders.fetch", defaultMessage: "Fetch" },
  fetchScope: { id: "webProviders.fetchScope", defaultMessage: "Fetch scope" },
  fetchScopeHint: { id: "webProviders.fetchScopeHint", defaultMessage: "Page fetches try this service only for matching addresses." },
  allUrls: { id: "webProviders.allUrls", defaultMessage: "All URLs" },
  remove: { id: "webProviders.remove", defaultMessage: "Delete web provider?" },
  removeHint: { id: "webProviders.removeHint", defaultMessage: "Saved settings and credentials will be removed. The provider can be re-added at any time." },
  unavailable: { id: "webProviders.unavailable", defaultMessage: "Unavailable" },
  unavailableHint: { id: "webProviders.unavailableHint", defaultMessage: "The plugin providing this service is not loaded. Its saved configuration is kept and can be deleted." },
}));
