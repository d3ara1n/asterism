import { describe, expect, it } from "vitest";
import { inlineImage, previewKind } from "./preview-kind.ts";

const reference = { kind: "file-reference" as const, ref: {
  source: { sessionId: "session", id: "directory", kind: "example/directory" }, locator: "file",
} };
const stored = { kind: "file" as const, file: { "$asterism.content": "00000000-0000-4000-8000-000000000001" } };

describe("Attachment preview eligibility", () => {
  it("allows an image reference on demand without fetching a thumbnail, even when a stored image also has an address", () => {
    const image = { ...reference, mediaType: "image/png" };
    expect(inlineImage(image)).toBe(false);
    expect(previewKind(image)).toBe("image");
    expect(inlineImage({ ...stored, ref: image.ref, mediaType: image.mediaType })).toBe(true);
  });
  it("allows playback only for stored media and never treats a player source as a PDF by filename", () => {
    expect(previewKind({ ...reference, mediaType: "video/mp4", filename: "clip.pdf" })).toBeNull();
    expect(previewKind({ ...reference, mediaType: "audio/ogg" })).toBeNull();
    expect(previewKind({ ...stored, mediaType: "video/mp4" })).toBe("video");
    expect(previewKind({ ...stored, mediaType: "audio/ogg" })).toBe("audio");
  });
  it("recognizes a PDF reference with only a filename but does not infer other formats from an extension", () => {
    expect(previewKind({ ...reference, filename: "notes.PDF" })).toBe("pdf");
    expect(previewKind({ ...reference, filename: "clip.mp4" })).toBeNull();
  });
});
