# Stateful controls for asynchronous operations

Filed on 2026-12-08. Status: implemented; GUI acceptance pending.

## Problem

Controls that start a backend operation flashed through intermediate states even when the operation completed almost immediately.

- **Configuration editor Save.** `Editor` in `packages/ui/src/configuration-forms.tsx` swapped the label to "Saving…" while busy, so the button changed width and the title bar shifted. For builtin configuration (`packages/builtin/src/configuration/renderer-state.tsx`), busy ended when the call returned, while the snapshot driving `dirty` arrived only after the change notification and a reread, causing Save (disabled) → Saving → Save (enabled) → Save (disabled).
- **Switches and selects in settings.** They showed the server value and set `disabled={busy}` while submitting, so a click dimmed the control, restored it, and only then moved it (~70 call sites used `disabled={busy}`).
- **Spinner-plus-disabled buttons.** ~35 files composed `Spinner` with `disabled` and `aria-busy` by hand, each with its own timing and layout jump.
- **`ResourceLocationActions`.** It showed a spinner before its icons on every mount, even when the capability lookup resolved within a frame.

## Decisions and implementation

- **Shared primitives in `packages/ui` (no third-party registry or new dependencies).** Built `async-control.ts` (`controlMotion`, `reduceDelayedControl`, `useDelayedControlPhase`, `useDelayedBusy`), `optimistic-value.ts` (`createLatestValueQueue`, `useOptimisticValue`), `ui/stateful-button.tsx` (`StatefulButton`, `StatefulIconButton`), and `ui/optimistic-switch.tsx` (`OptimisticSwitch`) on top of upstream `Button` and `Switch` without modifying `packages/ui/src/ui/button.tsx` or `switch.tsx`.
- **Timing tokens.** Added `controlMotion` (`busyDelay: 150ms`, `busyMinDuration: 300ms`, `successDuration: 1000ms`) and matching CSS custom properties (`--motion-busy-delay`, `--motion-busy-min`, `--motion-success-hold`) in `src/renderer/styles.css`, reusing `--motion-fast` and `--ease-out` for cross-fades and check stroke drawing.
- **Success feedback scope.** Opt-in (`showSuccess`), enabled on in-place Save actions (`Editor`, `EditorIsland`, `McpServerEditor`, `ShellProfileEditor`) and interrupted immediately when `dirty` becomes `true` again. Dialogs that close on completion, actions with immediate visible outcomes, and switches carry no success check.
- **Completion when visible & serialized optimistic writes.** `useSettingsAction` gained serialized `commit()` alongside single-flight `run()`; `packages/builtin/src/configuration/renderer-state.tsx` awaits `config.refresh()` before settling so snapshots are visible before `busy` ends or optimistic transitions commit; `ResourceLocationActions` gates its mount spinner with `useDelayedBusy`.
- **Call-site migration & docs.** Migrated host and builtin settings switches/selects, `Editor`, `ResourceLocationActions`, and asynchronous spinner buttons across host and `packages/builtin`, and updated `docs/development/design-system.md`.

## Validation and manual acceptance

- Unit tests cover deterministic state transitions (`packages/ui/src/async-control.test.ts`) and latest-wins write coalescing (`packages/ui/src/optimistic-value.test.ts`).
- Manual GUI acceptance in both light and dark schemes should verify: fixed-width `Editor` / `EditorIsland` Save check feedback and dirty interruption, non-dimming optimistic settings switches/selects (including rapid toggles), no spinner flash on fast `ResourceLocationActions` mounts, and reduced-motion phase swaps.
