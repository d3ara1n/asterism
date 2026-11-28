import { describe, expect, it, vi } from "vitest";
import { imageDataUrl } from "./share-image-runtime.ts";

describe("shared document image embedding", () => {
  it("rejects successful non-image responses and HTTP errors", async () => {
    await expect(imageDataUrl(new Response("<html></html>", { headers: { "content-type": "text/html; charset=utf-8" } })))
      .rejects.toMatchObject({ code: "unavailable", message: "The response is not an image (text/html)." });
    await expect(imageDataUrl(new Response("missing", { status: 404, headers: { "content-type": "image/png" } })))
      .rejects.toMatchObject({ code: "unavailable", message: "Image request failed (HTTP 404)." });
  });

  it("encodes the body under the bare media type", async () => {
    const response = new Response("<svg/>", { headers: { "content-type": "Image/SVG+XML; charset=utf-8" } });
    await expect(imageDataUrl(response)).resolves.toBe("data:image/svg+xml;base64,PHN2Zy8+");
  });

  it("cancels an oversized download before reading the rest of a body without Content-Length", async () => {
    const cancel = vi.fn();
    let chunks = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (chunks++ < 2) controller.enqueue(new Uint8Array(3 * 1024 * 1024));
        else controller.close();
      },
      cancel,
    }, { highWaterMark: 0 });
    const response = new Response(body, { headers: { "content-type": "image/png" } });

    await expect(imageDataUrl(response)).rejects.toMatchObject({ code: "unavailable" });
    expect(cancel).toHaveBeenCalledOnce();
  });
});
