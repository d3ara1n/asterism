# Guide maintainers through a release

Filed: 2026-12-21

**Outcome:** The [release skill](../../.agents/skills/release/SKILL.md) follows the two distribution channels rather than the original milestone proposal below. Publication and installed acceptance remain separate.

Provide a repository `release` skill and a public maintainer workflow that work from a fresh checkout. Document the actual release contract in [release operations](../../docs/development/releasing.md); use the skill to guide decisions, research and drafting. A maintainer should be able to complete the same work without a particular Agent.

## Walk through both paths

- For an ordinary release, identify the source and stable baseline, prepare the changelog, and guide candidate review and promotion. No epic is required.
- For a milestone, use `epic-review` to understand the goals that are ready together. Compare with the previous milestone as well as the previous stable release. Find other meaningful changes and check what is actually available, including previously hidden or withdrawn work. Draft the release title and What's New together. Leave editorial approval to the maintainer.

Follow the agreed [version selection](todo-2026-12-21-app-release-versions.md) and [content handoff](../todo-2026-12-21-release-content.md). Reuse `pre-release-review` for engineering review with the relevant comparison range. Make it clear where acceptance, source selection and explicit publication authorization are needed. Keep local preparation separate from remote actions.

After publication, help the maintainer record what shipped, keep unresolved work easy to find and archive concluded epics under the [planning conventions](../../docs/development/planning.md). Publishing a milestone does not close its related tasks or GitHub issues.

Walk through both paths without publishing. Check that a second maintainer can identify the intended candidate, approved material and next decision without the first maintainer's chat history.
