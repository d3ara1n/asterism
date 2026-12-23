# Quick window for pinned resource views

Filed: 2026-11-30. Superseded on 2026-12-23 by the [desktop Dynamic Island](../epic-2026-12-23-dynamic-island.md). The proposal below is historical, not shipped behavior. The island keeps resource pins but replaces the separate window, full-view transfer and mutual exclusion.

## Goal

Give users a lightweight way to return to specific resource views without starting the workbench. The first consumer is the builtin Agent: the quick window shows the existing conversation, composer, and run state for the pinned Agent. It neither opens the session canvas nor starts another conversation.

## First version

- Let the plugin offer **Pin to Quick Window** on a concrete resource. Each pin is a tab in one small host-owned window. Identify a pin by its plugin, view, and resource reference, so multiple Agents in the same session are distinct and renaming a resource does not break its pin. The tab should identify both the resource and its session.
- The host owns window lifecycle, tabs, and persisted pin selection. The plugin owns eligibility and compact content. Resolve the saved reference when opening a tab; if the resource or view is unavailable, show that and allow the pin to be removed. Do not scan for Agent kinds, assume a default Agent, or substitute another resource. Shape the contribution around the builtin consumer before deciding what to expose as public plugin API.
- Keep the main and quick windows mutually exclusive in the first version. Open the quick window only after the main window has closed. **Open in Main Window** closes the quick window through its normal draft guards, then opens the workbench at the selected resource. If closure is cancelled, keep the current window and view. Apply the same exclusivity to other native open actions.
- Create the quick window on demand with a lightweight renderer entry, without booting the workbench or mounting inactive tab contents. Closing either window destroys its renderer; there is no hidden or prewarmed window. Closing a view must not stop work already accepted by the background runtime.
- Add the quick window action to the Windows/Linux tray menu and the macOS Dock context menu. Keep the normal Dock activation behavior; a macOS menu-bar icon and a global shortcut are out of scope.

## Later, only if needed

Allow both windows to coexist only with an explicit transfer of the live view. The main-window card or object island shows that the view is open in the quick window and offers to move it back. The source must release the view before the destination mounts it; the transfer respects close guards and does not duplicate the composer.

## Acceptance

- Pin two Agents from the same session, reopen the quick window, and verify each tab returns to its own conversation and live run state. Renaming, removing, or disabling a target must not redirect a pin to another Agent.
- Verify that native open actions do not create a second window or duplicate the active view. Returning to the workbench selects the exact resource; cancelling a draft prompt leaves the source window intact.
- Verify in packaged builds that the platform entries work, closing either window leaves no application page mounted, and an accepted Agent task continues and is visible on reopen. Compare opening the quick window with opening the workbench to confirm that the quick entry does not initialize the canvas or unrelated views. GUI acceptance is manual.
