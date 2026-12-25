import { readFileSync } from "node:fs";
import { gt, valid } from "semver";
import { z } from "zod";
import type { UpdateIndex } from "../src/main/update-release.ts";

const releaseSchema = z.object({ tag_name: z.string(), draft: z.boolean(), prerelease: z.boolean() });

/** GitHub flags determine the channel; publication order does not determine version order. */
export function buildUpdateIndex(releases: z.infer<typeof releaseSchema>[]): UpdateIndex {
  const index: UpdateIndex = { stable: null, prerelease: null };
  for (const release of releases) {
    if (release.draft || !valid(release.tag_name)) continue;
    const channel = release.prerelease ? "prerelease" : "stable";
    const previous = index[channel];
    if (!previous || gt(release.tag_name, previous)) index[channel] = release.tag_name;
  }
  return index;
}

if (import.meta.main) {
  const pages = z.array(z.array(releaseSchema)).parse(JSON.parse(readFileSync(0, "utf8")));
  console.log(JSON.stringify(buildUpdateIndex(pages.flat()), null, 2));
}
