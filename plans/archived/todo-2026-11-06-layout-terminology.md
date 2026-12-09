# Unify layout concepts and names

Filed on 2026-11-06. Completed and archived on 2026-12-09.

Agreed vocabulary applied across renderer components, CSS hooks, and maintained docs (`docs/development/workbench.md`, `docs/development/telemetry.md`, `docs/development/glossary.md`):
- `Space` switches whole **Pages** (`PageSpec`, `.space-track`, `.space-page`, `--page-index`, `#page-<id>`).
- Whole-page composition uses plain flex composition (no extra page-container coordinator).
- `Weave` (`Weave.tsx`, `WeaveHandle`, `WeaveLayout`) coordinates the central root and ordinary Islands; `IslandStrip` remains its imperative store.
- Page-level side regions are **Docked panels** (`Dock` / `DockSlot`), while **Auxiliary panel** is reserved strictly for object-internal supplemental views (`ObjectSurface`).
- Shared panel chrome and backdrop hooks use `.panel*` and `.surface-backdrop`; `surface` stays strictly a visual treatment property (unused `PageSpec.surface` removed).

## Problem

The current layout vocabulary blurs page switching, Island coordination, and visual surfaces. `Space` switches declarations named `ScreenSpec` and renders `.space-screen` elements, while a nested `Screen` component coordinates Islands. The `surface` property controls visual treatment rather than identifying a page container.

The discussion used "Surface" as a provisional name for a whole page. It is not an approved replacement name.

## Responsibility model

- `Space` coordinates whole-page switching, such as the main page and settings. Inactive pages remain mounted and inert under the current implementation.
- A whole-page container provides composition and ordinary layout. It does not need another coordination mechanism merely to contain neighboring regions.
- `Screen` coordinates Islands: their arrangement, focus following, and associated operations.
- Visual surface treatment is distinct from both page identity and Island coordination.

The main-page composition has a session sidebar, a central Island-coordinating `Screen`, and an optional auxiliary panel as neighboring regions. The two side regions remain within the main page's viewport while open; only the central Island region moves with Island focus. All three leave together when switching to settings. Side regions intentionally reduce the central region's available width; preserving that width through automatic hiding or overlays is not the intended behavior. Users explicitly hide the sidebar or close the auxiliary panel.

The layout was implemented after this task was filed. Visual acceptance remains separate from terminology work. Naming changes should preserve this responsibility boundary without introducing additional navigation or responsive behavior.

## Deferred work

- [x] Review layout terminology across implementation and maintained documentation, including existing uses of Screen, Space, Surface, Island, and panel.
- [x] Propose a consistent vocabulary that distinguishes whole pages, page composition, Island coordination, and visual treatment; obtain agreement before changing domain terminology.
- [x] Apply the agreed names consistently to relevant components, types, styling hooks, comments, and maintained documentation without incidental behavior changes.
- [x] Verify that the resulting terminology describes actual responsibilities and does not imply an additional page-container coordinator.

## Validation

Check terminology, English language, semantic accuracy, and standalone readability. If implementation identifiers change, run the affected typechecks and builds. Behavioral layout changes require their own implementation scope and user visual acceptance.
