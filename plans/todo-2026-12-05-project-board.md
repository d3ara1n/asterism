# Project Board resource

Filed on 2026-12-05. Status: deferred.

## Goal

Provide a structured project-state synchronization resource (`Board`) for long-running, multi-step, multi-Agent work (such as multi-Agent `/goal` or Swarm-style workflows), filling the gap where the current flat `TodoList` is too simple to express phases, task grouping, dependencies, and shared deliverables.

## Agreed boundaries

- **Composable primitive, not a mode-specific container:** `Board` owns structured project and task state only. It must not embed a Coordinator, manage private worker lifecycles, or duplicate discussion threads.
- **Separation from communication:** Discussion and `@` wakeups belong to the session-scoped `Room` resource (`agent:<resourceId>` mentions); `Board` focuses on durable structured state that all participating Agents and the user can inspect at a glance.
- **Restrained notifications:** Avoid broadcasting every task mutation to every exposed Agent, which causes thundering-herd wakeups at multi-Agent scale.

## Completed prerequisites

- Generalized visible-scope linking via `resource_link` (`774c5c60`).
- Filtered one-hop `incoming` / `outgoing` links in `resource_inspect` (`774c5c60`).
- `agent:<resourceId>` reference URLs with Agent calling-card hover views and the timeline-backed `Room` resource (`35ebd10d`).

## Open decisions before implementation

- **Minimal data model:** Decide the smallest useful structure across goal statement, work groups/phases, task items, explicit `blocked_by` dependencies, owners/assignees, blockers, and deliverable/resource references.
- **Relationship with `TodoList`:** Decide whether `Board` coexists with cross-session `TodoList` (with `Board` scoped to session timeline history, matching `Room`) or replaces `TodoList` once its simpler single-list view covers lightweight usage.
- **Persistence and history semantics:** Confirm whether `Board` mutations are stored as session timeline records (so history rewind and branch selection reconstruct project state consistently with `Room` and Agent turns) or as current object data.
- **Notification contract:** Decide whether `Board` is silent (relying on `Room` mentions for wakeups) or supports selective notifications (for example, explicit assignment or dependency unblocking) using `resourceEventText` YAML frontmatter.
