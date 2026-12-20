# Author release content locally and publish it through CI

Filed: 2026-12-21

Replace the commit-derived stable changelog with material that maintainers write and approve locally. An Agent can help draft it. The release workflow should insert the approved text rather than write or reinterpret it during publication.

## Two editorial scopes

- Every stable release gets a changelog covering changes since the previous stable release, including any action an upgrade requires.
- A milestone also gets What's New. Its title is the release theme, chosen from the results rather than copied from an epic. Its story covers the period since the previous milestone, including capabilities shipped incrementally and notable changes outside the leading epic. Ground each claim in the selected version.

For example, if `2.2.4` is the last stable release before `2.3.0`, the changelog starts at `2.2.4` while What's New looks back to `2.2.0`. An upgrade instruction belongs in the changelog even if it does not fit the story.

## Work to resolve

Keep the approved English and Chinese What's New material in the repository and ship it with the [app](todo-2026-12-21-in-app-whats-new.md). Decide on the file layout, how to associate the changelog and story with their respective versions, and how to present the material on GitHub. Preserve accurate generated package versions and comparison links alongside editorial content.

Trace `scripts/prepare-release.ts`, the notes artifact and the GitHub Release body in `.github/workflows/release.yml`. Decide how approved copy reaches the [selected candidate](todo-2026-12-21-app-release-versions.md), what a later edit requires, and how unattended prereleases get their notes. Promotion must not accidentally use later work from main. Demonstrate the assembled output locally for a revision and a milestone without publishing either.
