import { implementCall, PluginApiError } from "@asterism-app/sdk/runtime";
import { FetchShareImage } from "./share-image-contract.ts";

/** An export waits for every embedded image, so a stalled server must not hold it indefinitely. */
const timeoutMs = 10_000;
const maxImageBytes = 5 * 1024 * 1024;

/** The runtime fetches through the application network, outside the renderer's content policy and CORS. */
export function createShareImageCall(userAgent: string) {
  return implementCall(FetchShareImage, async ({ url }, { signal }) => {
    const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
      headers: { "User-Agent": userAgent, Accept: "image/*" } });
    return { dataUrl: await imageDataUrl(response) };
  });
}

/** Only successful image responses embed; servers commonly answer a missing favicon with an HTML page. */
export async function imageDataUrl(response: Response): Promise<string> {
  const type = response.headers.get("content-type")?.split(";")[0]!.trim().toLowerCase() ?? "";
  if (!response.ok || !type.startsWith("image/")) {
    await response.body?.cancel();
    throw new PluginApiError("unavailable", response.ok
      ? `The response is not an image (${type || "no content type"}).`
      : `Image request failed (HTTP ${response.status}).`);
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  // Count bytes delivered by fetch, even without Content-Length. Exiting the iterator early cancels the download.
  if (response.body) {
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      if (size > maxImageBytes) throw new PluginApiError("unavailable", "The image exceeds the 5 MiB limit.");
      chunks.push(chunk);
    }
  }
  return `data:${type};base64,${Buffer.concat(chunks, size).toString("base64")}`;
}
