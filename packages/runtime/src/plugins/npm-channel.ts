import { prerelease } from "semver";
import { applicationVersion } from "../shared/application.ts";

/** The running build chooses the tag, independently of application update preferences. */
export const pluginChannel = prerelease(applicationVersion) ? "next" : "latest";

export function channelVersion(tags: Record<string, string>, channel: "latest" | "next" = pluginChannel): string | null {
  if (channel === "next" && tags.next !== undefined) return tags.next;
  return tags.latest ?? null;
}
