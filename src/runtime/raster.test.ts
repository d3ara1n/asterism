import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCanvas, loadImage, PDFDocument } from "@napi-rs/canvas";
import { imageSize } from "image-size";
import { assert, expect, it, onTestFinished } from "vitest";
import { renderRaster } from "./raster.ts";

async function fixture(data: Uint8Array): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "asterism-raster-"));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const path = join(root, "content");
  await writeFile(path, data);
  return path;
}

it("checks both decode limits from the header before opening a bitmap", async () => {
  // No frame data: admission must not require decoding the GIF.
  const gif = (width: number, height: number) => {
    const header = Buffer.alloc(10);
    header.write("GIF89a");
    header.writeUInt16LE(width, 6);
    header.writeUInt16LE(height, 8);
    return fixture(header);
  };
  expect(await renderRaster({ path: await gif(8000, 4000), kind: "inspect" }))
    .toEqual({ kind: "image", mediaType: "image/gif" });
  expect(await renderRaster({ path: await gif(16_385, 1), kind: "inspect" }))
    .toEqual({ kind: "error", code: "preview_too_large" });
  expect(await renderRaster({ path: await gif(8001, 4000), kind: "thumbnail" }))
    .toEqual({ kind: "error", code: "preview_too_large" });
});

it("scales extensionless images without flattening transparent pixels", async () => {
  const original = createCanvas(1024, 256);
  original.getContext("2d").fillRect(0, 0, 512, 256);
  const path = await fixture(await original.encode("png"));
  const result = await renderRaster({ path, kind: "thumbnail" });
  assert(result.kind === "raster");
  expect(imageSize(result.bytes)).toMatchObject({ type: "png", width: 512, height: 128 });
  const context = createCanvas(512, 128).getContext("2d");
  context.drawImage(await loadImage(result.bytes), 0, 0);
  expect(context.getImageData(64, 64, 1, 1).data[3]).toBe(255);
  expect(context.getImageData(448, 64, 1, 1).data[3]).toBe(0);
});

it("uses the displayed aspect ratio for a portrait JPEG stored sideways", async () => {
  const jpeg = await createCanvas(800, 400).encode("jpeg");
  // JPEG APP1 with one EXIF orientation tag (6 = rotate 90 degrees clockwise).
  const exif = Buffer.from("ffe100224578696600004d4d002a00000008000101120003000000010006000000000000", "hex");
  const path = await fixture(Buffer.concat([jpeg.subarray(0, 2), exif, jpeg.subarray(2)]));
  expect(await renderRaster({ path, kind: "inspect" })).toEqual({ kind: "image", mediaType: "image/jpeg" });
  const result = await renderRaster({ path, kind: "thumbnail" });
  assert(result.kind === "raster");
  expect(imageSize(result.bytes)).toMatchObject({ width: 256, height: 512 });
});

it("renders the selected PDF page within the edge and pixel budgets and reports the full page count", async () => {
  const pdf = new PDFDocument();
  pdf.beginPage(4000, 1000).fillRect(0, 0, 100, 100);
  pdf.endPage();
  pdf.beginPage(4000, 4000).fillRect(0, 0, 100, 100);
  pdf.endPage();
  const path = await fixture(pdf.close());
  const landscape = await renderRaster({ path, kind: "page", page: 1 });
  const square = await renderRaster({ path, kind: "page", page: 2 });
  assert(landscape.kind === "raster" && square.kind === "raster");
  expect(landscape.pages).toBe(2);
  expect(imageSize(landscape.bytes)).toMatchObject({ type: "jpg", width: 2048, height: 512 });
  expect(imageSize(square.bytes)).toMatchObject({ type: "jpg", width: 2000, height: 2000 });
});
