import { createCanvas, loadImage } from "@napi-rs/canvas";
import { imageSize } from "image-size";
import { expect, it } from "vitest";
import { encodeImage } from "./image-encoding.ts";
import { optimizableImage } from "./image.ts";

const signal = new AbortController().signal;

it("preserves the bottom of a full-page image beyond the WebP dimension limit instead of cropping it", async () => {
  const canvas = createCanvas(32, 18000);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 17900, 32, 100);
  const { bytes } = await encodeImage({ bytes: await canvas.encode("png"), mediaType: "image/png" }, signal, "browser");
  const { width, height, type } = imageSize(bytes);
  expect(type).toBe("webp");
  expect(height).toBeLessThanOrEqual(16383);
  expect(Math.abs(width - height * 32 / 18000)).toBeLessThan(1);
  const sample = createCanvas(1, 1).getContext("2d");
  sample.drawImage(await loadImage(bytes), 0, 1 - height);
  expect(sample.getImageData(0, 0, 1, 1).data[3]).toBe(255);
});

it("retains sharp terminal colors without chroma subsampling", async () => {
  const canvas = createCanvas(80, 24);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#202020";
  ctx.fillRect(0, 0, 80, 24);
  ctx.fillStyle = "#ff0080";
  ctx.fillRect(1, 0, 1, 24);
  const { bytes } = await encodeImage({ bytes: await canvas.encode("png"), mediaType: "image/png" }, signal, "terminal");
  const decoded = createCanvas(80, 24).getContext("2d");
  decoded.drawImage(await loadImage(bytes), 0, 0);
  expect(decoded.getImageData(0, 0, 80, 24).data).toEqual(ctx.getImageData(0, 0, 80, 24).data);
});

it("excludes animated PNGs from single-frame encoding", async () => {
  const png = await createCanvas(4, 4).encode("png");
  const beforeData = png.indexOf("IDAT") - 4;
  const animated = Buffer.concat([png.subarray(0, beforeData), Buffer.from("000000086163544c0000000200000000f38d9370", "hex"), png.subarray(beforeData)]);
  expect(optimizableImage(png, png.length, "image/png")).toBe(true);
  expect(optimizableImage(animated, animated.length, "image/png")).toBe(false);
});
