# Coordinate structured projects on a Project Board

A Project Board tracks structured work inside a single session with a shared `Goal`, optional parallel `Groups`, and a dependency-validated task graph. Use it when multiple tasks depend on each other, pass through review and refinement, or belong to a session's branching history.

**Project Board vs. Todo List:** Choose a **Project Board** for structured, single-session execution that needs a goal, parallel groups, `blockedBy` dependency ordering, `review <-> refine` cycles, timeline rewind/branch fidelity, and strictly targeted notifications. Choose a [Todo List](todo-lists.md) for flat, cross-session checklists that live outside session history, support completed-task retention limits or transfers, and broadcast creation, completion, and reopening notices across active sessions.

## Board state follows the session timeline

A Board stores its planning and updates on the session's timeline. Rewinding to an earlier point or switching branches restores the Board's goal, groups, and tasks for that branch without losing work recorded on other branches.

Saving a Board in a template copies the Board resource and its links without copying its goal, groups, or tasks. Each session created from that template starts with a clean Board ready for its own plan.

## Dependencies order readiness without enforcing execution

Tasks can declare `blockedBy` prerequisites and an explicit external `blocker` note. A task in `todo` is ready only when all its `blockedBy` prerequisites are `done` and it has no explicit `blocker`. Cycles and self-dependencies are rejected atomically during planning and updates.

Moving a task to `done` clears its explicit blocker and unblocks downstream tasks whose remaining dependencies are `done`. By contrast, **cancelling** a task leaves downstream `blockedBy` references intact and does not auto-unblock dependents; deleting a blocking task removes it from downstream `blockedBy` lists instead.

Moving a task from `review` back to `in_progress` or `todo` increments its refine revision counter (`R1`, `R2`, …) and preserves review feedback (`reviewNote`). Like a Todo List, a Board records assignments, deliverables (`outcome`), and acceptance criteria; it does not automatically schedule or guarantee that an owner is currently running.

## Access and notification exposure are independent directions

Making a Board available to an Agent grants that Agent tool access to read, plan, update, claim, and delete Board items. Exposing an Agent to a Board enables that Agent to receive targeted Board notifications. Leaving an Agent unexposed keeps it muted even when it has access to use the Board.

Board notifications never broadcast unassigned tasks or routine edits. They route only to exposed Agents for:

- Explicit assignment (`board.assigned`) when a task is assigned while actionable (`in_progress` or ready `todo`), reopened into an actionable state, or started directly from blocked `todo`.
- Unblocking (`board.unblocked`) when a ready `todo` task with an existing owner becomes unblocked.
- Review requests (`board.review_requested`) when a task enters `review` or changes reviewer while in `review`.
- Refine requests (`board.refine_requested`) when a task moves from `review` back to `in_progress` or `todo`.
- Explicit `[Name](agent:<name>)` mentions (`board.mentioned`) in `blocker`, `outcome`, or `reviewNote` text (outside code blocks). Spaces in multi-word Agent titles must be percent-encoded (`%20`) in `agent:<name>` links.

## Inspect tasks from the canvas or via references

On the workbench, the Board adapts between a weighted Kanban view (with collapsible `Todo` and `Done` rails and optional `Group` swimlanes) and a compact vertical pipeline when narrow. Clicking a task reference (`items/<id>`) opens that task directly in a live detail island; if you switch to a timeline branch where that task did not exist, the detail view reports that the task is no longer on the current timeline.
