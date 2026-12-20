# Present What's New in the application

Filed: 2026-12-21

Give users a moment of discovery when a milestone arrives. Show the release's own title and a few concrete things to try. Routine updates should stay lightweight. Keep upgrade decisions and actions easy to find.

The existing update controls in `src/renderer/features/updates/controls.tsx` link to a GitHub Release. Start from the actual update journey and the [design system](../docs/development/design-system.md). Review the proposed experience with the user before choosing a layout or changing interactions.

## Update behavior

- Offer the new story proactively only once per milestone. Let users reopen it on demand. Updating within a milestone (`2.2.1` to `2.2.2`) should not prompt them again.
- A user moving from `2.2.4` to `2.3.5` should still discover the `2.3` story, just as someone installing `2.3.0` would. The story belongs to the milestone, not just its first build.
- Make the [approved content](todo-2026-12-21-release-content.md) available offline in English and Chinese, without fetching a GitHub Release to display it.

## Questions for the design

- What should someone see before updating and after restarting? Where can they revisit the story, and what counts as having shown it?
- What happens when someone skips several milestones, installs fresh or follows previews?

Check the resulting experience in both languages with real rendering and manual acceptance. Include the ordinary update path as well as a milestone so the extra presentation does not obscure installation or restart.
