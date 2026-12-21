import { defineMessages } from "@asterism-app/sdk/contracts";
import { builtin } from "@asterism-app/builtin-api/contracts";

export const mediaMessages = builtin.messages("en", defineMessages({
  save: { id: "media.file.save", defaultMessage: "Save file" },
  folderDrop: { id: "media.file.folderDrop", defaultMessage: "Choose files inside the folder to attach them." },
  saveAs: { id: "media.file.saveAs", defaultMessage: "Save as…" },
  saved: { id: "media.file.saved", defaultMessage: "Saved {name}" },
  downloadRequested: { id: "media.file.downloadRequested", defaultMessage: "Download requested for {name}" },
  preview: { id: "media.image.preview", defaultMessage: "Preview image" },
  audioPreview: { id: "media.audio.preview", defaultMessage: "Preview audio" },
  videoPreview: { id: "media.video.preview", defaultMessage: "Preview video" },
  saveFailed: { id: "media.file.saveFailed", defaultMessage: "The file could not be saved." },
  attach: { id: "media.attachments.add", defaultMessage: "Attach files" },
  remove: { id: "media.attachments.remove", defaultMessage: "Remove file" },
  uploading: { id: "media.attachments.uploading", defaultMessage: "Adding files…" },
  cancel: { id: "media.attachments.cancelUpload", defaultMessage: "Cancel upload" },
  pdfPreview: { id: "media.pdf.preview", defaultMessage: "Preview PDF" },
  pdfPreviousPage: { id: "media.pdf.previousPage", defaultMessage: "Previous page" },
  pdfNextPage: { id: "media.pdf.nextPage", defaultMessage: "Next page" },
  pdfPages: { id: "media.pdf.pages", defaultMessage: "{page, number} / {pages, number}" },
  pdfZoomIn: { id: "media.pdf.zoomIn", defaultMessage: "Zoom in" },
  pdfZoomOut: { id: "media.pdf.zoomOut", defaultMessage: "Zoom out" },
  pdfFitWidth: { id: "media.pdf.fitWidth", defaultMessage: "Fit to width" },
  pdfPasswordRequired: { id: "media.pdf.passwordRequired", defaultMessage: "Password-protected PDF" },
  unavailable: { id: "media.preview.unavailable", defaultMessage: "Preview unavailable" },
  previewTooLarge: { id: "media.preview.tooLarge", defaultMessage: "This file is too large to preview." },
  failed: { id: "media.attachments.addFailed", defaultMessage: "The file could not be added. Try again." },
}));
