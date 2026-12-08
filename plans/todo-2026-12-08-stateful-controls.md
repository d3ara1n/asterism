# Stateful controls for asynchronous operations

Filed on 2026-12-08. Status: deferred.

## Problem

Controls that start a backend operation flash through intermediate states even when the operation completes almost immediately.

- **Configuration editor Save.** `Editor` in `packages/ui/src/configuration-forms.tsx` swaps the label to "Saving…" while busy, so the button changes width and the title bar shifts. For builtin configuration (`packages/builtin/src/configuration/renderer-state.tsx`), busy ends when the call returns, but the snapshot that drives `dirty` arrives only after the change notification and a reread. The button goes Save (disabled) → Saving → Save (enabled) → Save (disabled).
- **Switches and selects in settings.** They show the server value and set `disabled={busy}` while submitting, so a click dims the control, restores it, and only then moves it. About 70 call sites use `disabled={busy}`.
- **Spinner-plus-disabled buttons.** About 35 files compose `Spinner` with `disabled` and `aria-busy` by hand (dialogs, Web Access, plugins, MCP, templates, and others), each with its own timing.
- **`ResourceLocationActions`.** It shows a spinner before its icons on every mount, even when the capability lookup resolves within a frame.

## Direction

shadcn/ui documents only composing `Spinner` inside `Button` and leaves the asynchronous state to the application. Third-party shadcn-compatible registries (for example Tent UI and goodui stateful buttons, Animata and Kenawak status buttons) converge on the same model, which fits the existing Motion dependency:

- One status per control: `idle → loading → success | error → idle`, rather than independent booleans.
- A fixed-size button whose label, spinner, and result icon cross-fade in one grid cell, so the width never changes.
- Busy is not `disabled`: the control keeps its look and focus, sets `aria-busy`, and ignores repeated activation.
- Success shows a drawn check and a success tone briefly before returning to its resting state; error returns to idle or shows a short error state. Status is announced to assistive technology, and reduced motion swaps states without movement.

Asterism-specific additions:

- **Delayed busy.** Show loading only when the operation outlasts a short threshold, and keep it for a minimum time once shown, so fast operations go straight to the final state.
- **Optimistic values.** Switches and selects show the chosen value immediately (React 19 `useOptimistic`) and roll back on failure, without disabling while pending.
- **Completion when visible.** An operation ends when its effect is visible to the entry, such as the refreshed configuration snapshot, not when the call returns.

## Open decisions

- Whether success feedback applies to every primary action or only title-bar Save actions; switches carry no success feedback.
- Exact delay, minimum display, and success durations, to be added as motion tokens.
- Whether to vendor a registry component or build the control from `Button` and Motion in `packages/ui`.

## Scope when implemented

A shared stateful button and optimistic-value helpers in `packages/ui`, migration of the call sites above, and a design system update under Buttons, Feedback and status, and Motion.
