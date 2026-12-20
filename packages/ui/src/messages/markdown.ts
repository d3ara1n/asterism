import { defineMessages, pluginNamespace } from "@asterism-app/sdk/contracts";

export const markdownMessages = pluginNamespace("asterism.host").messages("en", defineMessages({
  markdownFootnotes: { id: "markdown.footnotes.label", defaultMessage: "Footnotes" },
  markdownFootnoteBack: { id: "markdown.footnotes.backReference", defaultMessage: "Back to reference" },
  markdownDiagramFailed: { id: "markdown.diagram.renderFailed", defaultMessage: "Could not render diagram" },
  markdownImage: {
    id: "markdown.image.view",
    defaultMessage: "View image",
  },
  markdownImageFailed: {
    id: "markdown.image.loadFailed",
    defaultMessage: "Image could not be loaded. Open source",
  },
}));
