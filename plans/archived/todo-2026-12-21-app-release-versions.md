# Choose the app version and prepare candidates

Filed: 2026-12-21

**Disposition:** Retired. Preserve automatic version calculation and candidate promotion. The proposal below was not adopted.

Separate the decision to publish a candidate from the significance of an app release. The current planner in `scripts/release-version.ts` derives the app increment from the highest applicable commit impact. A feature should be able to ship in an ordinary revision.

## Intended policy

- Continue the current numbering without a reset. Read the three numbers as generation, milestone and revision. From `2.2.3`, the default is `2.2.4`, a milestone is `2.3.0`, and an explicit decision to start a new product generation gives `3.0.0`. Preview and stable are distribution channels, not generations.
- Choose a milestone (minor increment) when one or more epics justify it. The first ready goal can lead; there is no queue of reserved versions. An epic can span many revisions, including releases where a feature remains hidden.
- Keep public npm package SemVer and commit scopes independent. Retain clear communication of incompatible app changes even when they no longer determine its version.

## Decisions and constraints

Select the target before building its candidate. Moving from an ordinary preview to a milestone means building and testing a milestone candidate. Promotion removes the prerelease suffix from the selected candidate; it does not choose a new version or pick up later changes from main.

Decide how a maintainer specifies the target and how subsequent manual runs continue that target. Preserve increasing versions across the transition: after `2.2.0-prerelease.11`, a default calculation from stable `2.1.0` must not send preview users back to `2.1.1-prerelease.1`. Account for package-only changes and the case where only release material changes. Coordinate with [release content](../todo-2026-12-21-release-content.md).

Check version ordering for installed stable and preview users, candidate numbering and promotion against published history. Preserve the selected source and matching public packages. Update the release scripts, workflows, commit guidance and engineering documentation together when the behavior changes.
