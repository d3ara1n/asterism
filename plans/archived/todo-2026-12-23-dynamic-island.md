# Deliver the desktop Dynamic Island

Filed: 2026-12-23

The [epic](epic-2026-12-23-dynamic-island.md) owns the product rules. This plan records integration decisions and desktop acceptance criteria. The user confirmed acceptance of the desktop Dynamic Island. The goal is a usable path from background work to a reply, not a second workbench.

## Decisions

1. **Shared reminders.** Use one desktop owner for unread marks independent of either page. Keep current workbench session-level consumption. Expanding an island item consumes only that resource's reminders; compact display alone does not. Keep OS delivery preferences and suppression separate from island membership.
2. **Pins and fallback.** Offer pinning from the workbench as well as the island. Pins survive restart. Use a small host panel with identity, pin controls and exact-resource navigation without an Expanded View. Do not wake sessions merely to render a pin.
3. **Utility and content.** The builtin plugin automatically summarizes completed replies when the island is enabled and Utility is configured, independently of view mounts. Keep them out of history and model context. Render basic Markdown with a main-window route for unsupported rich content.
4. **Desktop behavior.** Dynamic Island, Compact View and Expanded View are the product terms. Provide an opt-in switch on macOS and Windows, hidden on Linux. Use one identical interface, including motion and controls, on all supported platforms. Platform differences belong to native availability and placement only. Start on the primary display at the top edge.

## Implementation and verification

The workbench and desktop island share the [desktop reminder owner](../../src/main/desktop-reminders.ts), not the operating system's notification handles. A [page-specific port](../../src/main/renderer-page.ts) connects each renderer to the same runtime. The [island window](../../src/main/dynamic-island.ts) owns its own sizing and placement; explicit pins, enablement and the relative horizontal anchor persist. The [placement calculation](../../src/main/island-placement.ts) separates the native stage from its visible surface. The [drag handler](../../src/renderer/features/dynamic-island/drag.ts) distinguishes clicks, moves and stowing. A sleeping session can release live instances without deleting the underlying resources.

The [selection logic](../../src/renderer/features/dynamic-island/selection.ts) combines work, reminders, pins and the expanded item. A selected [resource view](../../src/renderer/features/dynamic-island/SelectedResource.tsx) binds the session without mounting a workbench. Neither view activates a sleeping session. Saved resource identities remain navigable through the workbench. The [SDK extension guide](../../packages/sdk/docs/views-and-settings.md#offer-a-desktop-dynamic-island-entry) covers optional views and page preparation. The [Agent entry](../../packages/builtin/src/agent/dynamic-island/AgentIsland.tsx) and [summary service](../../packages/builtin/src/agent/island-summary.ts) own the first plugin behavior.

The integration review covered desktop lifecycle, rendering and Agent interactions. Checks passed: typechecks, bilingual message extraction, focused unit and contract tests, application build and the opt-in plugin integration suite. The integration review did not include GUI testing or live Utility calls.

## Coordination for follow-up

Assign one writer per file, including translations, styles, exports and tests. Parallel work used seven disjoint areas: desktop lifecycle, session binding, shell, controls, workbench navigation, Agent presentation and Utility. The lead owns shared contracts, selection, tool interaction, registration, localization and combined verification. Coordinate changes to shared files through one owner and run builds serially.

## Acceptance criteria

Start manual checks with one unmodified resource and one builtin Agent.

- **Placement and stowing:** on macOS and Windows, move the compact item across a maximized browser. Check that releasing a drag does not expand it, both edges remain reachable, and expansion, collapse and resource count changes keep the surface visible. Test a cancelled drag, display changes, mixed scaling and restart. Drag up, move the strip, and check that clicks outside the visible surface still reach the browser. Verify that new work and reminders, including after an empty interval, update the strip without restoring Compact View. Clicking the strip must not consume reminders. Check status visibility with reduced motion.
- **Preview feedback:** ask whether the island still blocks frequent actions, whether users discover how to stow and restore it, and whether they need automatic stowing, hover preview or display selection.
- **Membership and navigation:** two same-session Agents stay distinct through rename, new notices and switching. A passive instance alone stays out. Reading one item does not discard another. Copy text in an unrelated app while viewing an idle, read item; it remains available until explicitly left. Pins survive collapse without preventing selection changes. Removed targets never redirect. Check an empty island, main-window close/reopen, cancelled navigation and application quit. Let a session sleep with a selected unread item. Open a pinned Note in the workbench and verify that only this explicit navigation wakes its session.
- **Streaming:** same-block deltas and live-to-saved handoff do not replace the reply. The next visible block replaces it once. A tool, thinking, failure or limit preserves the last text. A newly started interaction does not inherit an older summary. Completion keeps the reply tail until a summary arrives. Missing Utility never delays status. No tool history, reasoning text or widget source appears in the compact line.
- **Interaction:** open the island after a question is already waiting. Answer from either window and see the other stop offering the action. Preserve a quick-reply draft through the question and a separate workbench draft through quick reply. Verify main-window routing for unsupported interactions, unchanged noninteractive tool availability and no duplicate submission.
- **Checks:** use focused deterministic tests for membership, selection and output transitions where they add evidence. Run typechecks, affected tests, localization checks and the normal build on the integrated tree. Include the opt-in plugin suite for changes to loading, shared SDK identity or packaging. Use isolated data. Manually accept real rendering, motion, focus, positioning, text entry and window coexistence on macOS and Windows; verify Linux has no island. Do not substitute a launch-and-kill smoke test.
