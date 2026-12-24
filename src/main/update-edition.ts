import { net } from "electron";
import { whatsNewAssetSchema, type UpdateEdition } from "@asterism-app/runtime/shared/whats-new.ts";

/** The release's own channel determines its edition, including stable updates offered to preview users. */
export async function fetchEdition(base: string, version: string, prerelease: boolean, signal: AbortSignal): Promise<UpdateEdition | null> {
  try {
    const response = await net.fetch(`${base}whats-new.json`, { signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]) });
    if (!response.ok) throw new Error(`What's New returned HTTP ${response.status}.`);
    const asset = whatsNewAssetSchema.parse(await response.json());
    if (asset.version !== version || (asset.content.channel === "prerelease") !== prerelease)
      throw new Error("What's New does not describe the selected update.");
    return { asset, coverUrl: prerelease ? null : `${base}cover.webp` };
  } catch (error) {
    if (!signal.aborted) console.warn("Could not load What's New.", error);
    return null;
  }
}
