import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { imageSizeFromFile } from "image-size/fromFile";
import type { RasterRequest, RasterResult } from "@asterism-app/runtime/shared/raster.ts";

const imagePixels = 32_000_000;
const imageSide = 16_384;
const pagePixels = 4_000_000;
const pageSide = 2048;

function tooLarge(width: number, height: number): boolean {
  return width > imageSide || height > imageSide || width * height > imagePixels;
}

async function renderPage(path: string, pageNumber: number): Promise<RasterResult> {
  const { getDocument, PasswordException } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  // PDF.js's Node data factory reads local filesystem paths, not file: URLs.
  const root = dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));
  const task = getDocument({
    url: pathToFileURL(path),
    cMapUrl: `${root}/cmaps/`,
    standardFontDataUrl: `${root}/standard_fonts/`,
    wasmUrl: `${root}/wasm/`,
    useWorkerFetch: false,
    disableStream: true,
    disableAutoFetch: true,
    maxImageSize: imagePixels,
    stopAtErrors: true,
  });
  try {
    const document = await task.promise;
    const page = await document.getPage(pageNumber);
    const { width, height } = page.getViewport({ scale: 1 });
    const scale = Math.min(pageSide / Math.max(width, height), Math.sqrt(pagePixels / (width * height)));
    if (!Number.isFinite(scale) || scale <= 0 || width <= 0 || height <= 0) return { kind: "error", code: "unavailable" };
    const viewport = page.getViewport({ scale });
    const { createCanvas } = await import("@napi-rs/canvas");
    const canvas = createCanvas(Math.max(1, Math.floor(viewport.width)), Math.max(1, Math.floor(viewport.height)));
    // The public declaration describes a DOM canvas; the Node backend uses @napi-rs/canvas.
    type PageCanvas = Parameters<typeof page.render>[0]["canvas"];
    await page.render({ canvas: canvas as unknown as PageCanvas, viewport }).promise;
    return { kind: "raster", bytes: Uint8Array.from(await canvas.encode("jpeg", 90)), mediaType: "image/jpeg", pages: document.numPages };
  } catch (error) {
    if (error instanceof PasswordException) return { kind: "error", code: "preview_password" };
    throw error;
  } finally {
    await task.destroy();
  }
}

export async function renderRaster(request: RasterRequest): Promise<RasterResult> {
  try {
    if (request.kind === "page") return await renderPage(request.path, request.page);

    // image-size reads a bounded prefix. Inspect never opens a bitmap decoder.
    const { width, height, type } = await imageSizeFromFile(request.path);
    if (!width || !height || (type !== "png" && type !== "jpg" && type !== "webp" && type !== "gif"))
      return { kind: "error", code: "unavailable" };
    if (tooLarge(width, height)) return { kind: "error", code: "preview_too_large" };
    if (request.kind === "inspect") return { kind: "image", mediaType: type === "jpg" ? "image/jpeg" : `image/${type}` };

    // Decode the approved extensionless file as bytes. EXIF can swap the decoded axes.
    const { createCanvas, loadImage } = await import("@napi-rs/canvas");
    const image = await loadImage(await readFile(request.path));
    const { naturalWidth, naturalHeight } = image;
    if (tooLarge(naturalWidth, naturalHeight)) return { kind: "error", code: "preview_too_large" };
    const scale = Math.min(1, 512 / Math.max(naturalWidth, naturalHeight));
    const canvas = createCanvas(Math.max(1, Math.round(naturalWidth * scale)), Math.max(1, Math.round(naturalHeight * scale)));
    const context = canvas.getContext("2d");
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return { kind: "raster", bytes: Uint8Array.from(await canvas.encode("png")), mediaType: "image/png", pages: 1 };
  } catch {
    return { kind: "error", code: "unavailable" };
  }
}
