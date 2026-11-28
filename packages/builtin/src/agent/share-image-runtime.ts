import { implementCall, PluginApiError } from "@asterism-app/sdk/runtime";
import { FetchShareImage } from "./share-image-contract.ts";

/** An export waits for every embedded image, so a stalled server must not hold it indefinitely. */
const timeoutMs = 10_000;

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
  return `data:${type};base64,${Buffer.from(await response.arrayBuffer()).toString("base64")}`;
}
