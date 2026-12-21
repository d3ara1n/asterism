import { defineMessages, pluginNamespace } from "@asterism-app/sdk/contracts";

export const markdownMessages = pluginNamespace("asterism.host").messages("en", defineMessages({
  copyCode: { id: "markdown.copyCode", defaultMessage: "Copy code" },
  copied: { id: "markdown.copied", defaultMessage: "Copied" },
  copyFailed: { id: "markdown.copyFailed", defaultMessage: "Could not copy" },
  copyCodeFailed: { id: "markdown.copyCodeFailed", defaultMessage: "Code selected. Press Ctrl+C or ⌘C to copy." },
  chartData: { id: "markdown.chartData", defaultMessage: "Data" },
  chartImage: { id: "markdown.chartImage", defaultMessage: "Copy chart as image" },
  copyMore: { id: "markdown.copyMore", defaultMessage: "More ways to copy" },
  copyAs: { id: "markdown.copyAs", defaultMessage: "Copy as" },
  chartTable: { id: "markdown.chartTable", defaultMessage: "Table" },
  chartCells: { id: "markdown.chartCells", defaultMessage: "Cells for a spreadsheet" },
  chartMarkdown: { id: "markdown.chartMarkdown", defaultMessage: "Markdown table" },
  chartFailed: { id: "markdown.chartFailed", defaultMessage: "Could not render chart" },
  chartAdjusted: { id: "markdown.chartAdjusted", defaultMessage: "Chart adjusted" },
  fileView: { id: "markdown.fileView", defaultMessage: "View" },
  filePreview: { id: "markdown.filePreview", defaultMessage: "Preview" },
  fileSource: { id: "markdown.fileSource", defaultMessage: "Source" },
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
