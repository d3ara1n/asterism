import { defineMessages, pluginNamespace } from "@asterism-app/sdk/contracts";

export const widgetMessages = pluginNamespace("asterism.builtin").messages("en", defineMessages({
  title: { id: "widget.title", defaultMessage: "Interactive preview" },
  rendering: { id: "widget.rendering", defaultMessage: "Preparing interactive preview…" },
  desktopOnly: { id: "widget.desktopOnly", defaultMessage: "Interactive preview is available in the desktop app." },
  incomplete: { id: "widget.incomplete", defaultMessage: "The interactive preview is incomplete." },
  expand: { id: "widget.expand", defaultMessage: "Open in island" },
  failed: { id: "widget.failed", defaultMessage: "Interactive preview could not be rendered." },
  scriptError: { id: "widget.scriptError", defaultMessage: "Preview script error: {message}" },
}));
