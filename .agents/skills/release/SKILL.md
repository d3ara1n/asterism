---
name: release
description: Prepare an Asterism preview or promote a tested preview to stable. Research the selected release range, write and preview bilingual What's New, design stable cover art, and guide the maintainer through approval and publication.
---

# Prepare an Asterism release

Read the repository's `AGENTS.md` and [Release operations](../../../docs/development/releasing.md). Work from the repository root. The maintainer chooses **when** to ship and which candidate to promote. An epic is evidence of intent, not a release gate.

## Establish the edition

1. Check the branch, working tree, available history and release tags. Separate uncommitted work from the selected product. Point out missing tags or an unexpected source; obtain permission before changing the checkout.
2. Run `npm run release:plan` for a preview or `npm run release:plan -- <published-preview-tag>` for stable. Use the printed path, source SHA, baseline tag and SHA, and proposed package versions. If there is nothing eligible, report that and stop. The plan is not a reservation.
3. Read `git log --first-parent` and `git diff` from the printed baseline to the **source SHA**. For the first edition use the source history. Verify behavior with `git show <source>:<path>`, the matching manual and targeted evidence. A promotion can be far behind HEAD. For an engineering audit use [pre-release-review](../pre-release-review/SKILL.md) with those exact endpoints. Fixing an application defect in a candidate requires choosing and testing a new candidate.

## Edit for someone deciding whether to restart

Write `releases/<version>/whats-new.json` using the [material contract](../../../docs/development/releasing.md#prepare-whats-new). Keep all three printed range fields. Pull related changes together into outcomes, not a list of commits. Confirm what is actually available, including defaults, opt-ins, platform limits and any action required **before** updating. Check breaking changes and removals even if they are not the headline.

- **Preview:** compare with the preceding preview. Pick one to three actual entries as highlights. Lead with the most useful new capability, or a symptom someone will recognize in a fixes-only build. Short descriptions should also work on their own in the popover. No theme, summary or cover.
- **Stable:** compare with the previous stable. Review intervening previews as leads. Collapse iteration into the final experience, drop withdrawn changes and include meaningful work outside the leading epic. Write one short, concrete headline and a one- or two-sentence summary. Even a maintenance release can name the problem it solves. Create original cover art using the [cover studio notes](references/covers.md).
- **Both:** write English and Simplified Chinese for the same facts in natural product language. Use established UI terms. Prefer what someone can do or which problem no longer occurs over implementation names. Avoid filler, invented benefits, unsupported performance claims and developer-only churn. A package-only change can say exactly which plugin authors it affects. Put required actions in **upgrade** at the top, not just in a feature description.

See the [preview](references/preview/whats-new.json) and [stable](references/stable/whats-new.json) studies for tone. These are illustrative client assets, not approved release files. Reuse the shape of `content`, not their version, range or claims.

## Review and hand off

Run `npm run release:check` with the same tag argument, if any. Present the exact range, two-language reading copy, selected highlights or cover, package impact and remaining acceptance questions. Show the short popover copy and full dialog text separately. For stable, include the exported cover. Leave installed GUI acceptance to the maintainer. If copy or art changes, check and review the resulting edition again.

Keep the release directory in its own non-release commit. Ask separately for approval of the material, commit, push and workflow dispatch. Follow the corresponding preview or promotion procedure in Release operations; a materials commit alone never authorizes publication. If the comparison or version changes, return to the plan and review the changed story with the maintainer.

After an authorized publication, check the released tag, source, notes, edition assets and matching packages. Report installed acceptance separately. Record genuine follow-ups; use [epic-review](../epic-review/SKILL.md) for goals whose outcome needs assessment. Publishing does not automatically retire an epic or its tasks.
