import { defineMessages, pluginNamespace } from "@asterism-app/sdk/contracts";

export const dynamicIslandSettingsMessages = pluginNamespace("asterism.host").messages("en", defineMessages({
  title: { id: "dynamicIslandSettings.title", defaultMessage: "Dynamic Island" },
  summary: { id: "dynamicIslandSettings.summary", defaultMessage: "Follow work and reply from the top of the screen, even in other apps." },
  saveFailed: { id: "dynamicIslandSettings.saveFailed", defaultMessage: "Could not save Dynamic Island settings." },
  unavailable: { id: "dynamicIslandSettings.unavailable", defaultMessage: "Dynamic Island is unavailable: {reason}" },
  pin: { id: "dynamicIslandSettings.pin", defaultMessage: "Pin to Dynamic Island" },
  unpin: { id: "dynamicIslandSettings.unpin", defaultMessage: "Unpin from Dynamic Island" },
  pinFailed: { id: "dynamicIslandSettings.pinFailed", defaultMessage: "Could not update Dynamic Island pins." },
}));
