import { gt, inc, parse, prerelease, rcompare, valid } from "semver";
import { APP_SCOPE, commitHasScope, commitsAfter, hasReleasableChanges, previousRelease, releaseNotes, type PublishedRelease, type ReleaseInput } from "./release-commits.ts";

export interface ReleasePlan {
  version: string;
  prerelease: boolean;
  sourceSha: string;
  notes: string;
}

const versionOf = (release: PublishedRelease) => {
  const version = valid(release.tag);
  if (!version) throw new Error(`Invalid release tag: ${release.tag}`);
  return version;
};
const coreVersion = (version: string) => {
  const parsed = parse(version)!;
  return `${parsed.major}.${parsed.minor}.${parsed.patch}`;
};

/** Accumulate version impact from the first published release until a stable release establishes the baseline. */
export function planRelease(input: ReleaseInput): ReleasePlan | null {
  const published = [...input.releases].sort((a, b) => rcompare(versionOf(a), versionOf(b)));
  const reserved = new Set(published.map(versionOf));
  for (const tag of input.tags) {
    const value = tag.startsWith("v") && valid(tag);
    if (value) reserved.add(value);
  }
  const stable = published.find(release => !release.prerelease && prerelease(versionOf(release)) === null);
  const stableVersion = stable ? versionOf(stable) : null;
  let version: string;
  let notesFrom: string | null;
  let notesCommits;

  if (input.mode === "release") {
    const source = published.find(release => release.tag === input.sourceTag);
    if (!source?.prerelease || source.sha !== input.sourceSha) throw new Error("Select a published prerelease to promote.");
    const parsed = parse(versionOf(source))!;
    if (!parsed.prerelease.length) throw new Error("The selected release has no prerelease version suffix.");
    version = coreVersion(versionOf(source));
    // A stable version exceeds all prereleases for the same target; promoting an old candidate would send newer prerelease users back to old code.
    if ([...reserved].some(value => coreVersion(value) === version && prerelease(value) && gt(value, parsed)))
      throw new Error("Select the newest prerelease for this target version.");
    if (stableVersion && !gt(version, stableVersion)) throw new Error("Promotion must be newer than the latest stable release.");
    notesFrom = stable?.tag ?? null;
    notesCommits = commitsAfter(input.commits, stable?.sha);
  } else {
    if (!hasReleasableChanges(input)) return null;
    let target = "0.1.0";
    // The first published release establishes the range for subsequent version calculations.
    const baseline = stable ?? published.at(-1);
    if (baseline) {
      const levels = commitsAfter(input.commits, baseline.sha)
        .filter(commit => commitHasScope(commit, APP_SCOPE))
        .map(commit => commit.level);
      const level = levels.includes("major") ? "major" : levels.includes("minor") ? "minor" : "patch";
      target = inc(coreVersion(versionOf(baseline)), level)!;
    }
    const highest = published[0];
    // Preserve an already published higher prerelease target in the current cycle (for example across rule transitions).
    if (highest && highest.prerelease && (!stableVersion || gt(versionOf(highest), stableVersion))) {
      const highestTarget = coreVersion(versionOf(highest));
      if (gt(highestTarget, target)) target = highestTarget;
    }
    const prefix = `${target}-prerelease.`;
    const existing = [...reserved].filter(value => value.startsWith(prefix) && /^\d+$/.test(value.slice(prefix.length))).sort(rcompare);
    version = existing.length ? inc(existing[0]!, "prerelease", "prerelease")! : `${prefix}1`;
    if (highest && !gt(version, versionOf(highest))) throw new Error("The calculated prerelease must be newer than published versions. Check commit messages and the release baseline.");
    const previous = previousRelease(input);
    notesFrom = previous?.tag ?? null;
    notesCommits = commitsAfter(input.commits, previous?.sha);
  }
  if (reserved.has(version)) throw new Error(`Version v${version} is already reserved.`);
  return { version, prerelease: input.mode === "prerelease", sourceSha: input.sourceSha,
    notes: releaseNotes(notesCommits, input.repository, notesFrom, `v${version}`) };
}
