# Project Board resource

Filed on 2026-12-05. Updated on 2026-12-09. Status: design settled; implementation deferred.

This document is the canonical design plan for the built-in `Board` resource. Related workflow plans (such as [todo-2026-12-05-swarm-workflow-skill.md](todo-2026-12-05-swarm-workflow-skill.md)) reference this specification.

## Goal and positioning

Provide a session-scoped, timeline-captured structured project-state resource (`Board`) for long-running, multi-step single-Agent and multi-Agent work (such as `/goal` execution and Swarm workflows), representing both **space topology** (parallel tracks/workstreams or phases) and **time topology** (explicit task dependencies and execution flow).

### Core boundaries

- **Coexistence with `TodoList`:** `TodoList` remains cross-session and outside session timelines (serving persistent Super Agent workflows). `Board` is session-scoped and reconstructed from session timeline records, so rewinding or branching conversation history reconstructs `Board` state consistently alongside `Room` and `Note`.
- **Composable, self-contained primitive:** `Board` owns structured project state, dependency validation, review/refine handoff fields, and targeted notifications. It must not embed a Coordinator, spawn or manage worker lifecycles, inline a specific orchestration workflow, or duplicate discussion threads.
- **Paradigm-neutral roles:** Fields such as `owner` and `reviewer` accept any Actor (`user` or an `Agent`) or remain `null`. `Board` never mandates who plans, executes, or reviews—workflows and skills decide whether tasks are self-claimed, assigned via `Room`, or assigned directly to spawned workers.
- **Separation from communication:** Open-ended brainstorming, design discussion, and cross-member coordination belong to `Room` (which may even be retired once a Swarm transitions from design to direct worker implementation). `Board` remains the durable structured source of truth for execution state and deliverables.

## Completed prerequisites

- Generalized visible-scope linking via `resource_link` and filtered one-hop `incoming` / `outgoing` links in `resource_inspect` (`774c5c60`).
- `agent:<name>` reference URLs with Agent calling-card hover views and the timeline-backed `Room` resource (`35ebd10d`).
- Timeline snapshot + delta folding pattern established in `Note` (`packages/builtin/src/notes/timeline.ts`).

## Data model

```text
BoardState
├── goal: string | null                    // Concise project goal or stop condition (Markdown)
├── groups: BoardGroup[]                   // Optional ordered space tracks / workstreams / phases
│   └── { id, title, description? }        // e.g. G-1 "Backend API", G-2 "Frontend UI"
└── tasks: BoardTask[]                     // Ordered tasks forming a DAG
    ├── id: string                         // Readable board-local ID ("T-1", "T-2", ...)
    ├── title: string                      // Single-line task title
    ├── groupId: string | null             // Optional group; null keeps simple boards flat
    ├── status: "todo" | "in_progress" | "review" | "done" | "cancelled"
    ├── owner: Actor | null                // Optional assignee (user | agent); null = unassigned
    ├── reviewer: Actor | null             // Optional reviewer (user | agent); null = unassigned/none
    ├── blockedBy: string[]                // Explicit upstream task IDs (cross-group allowed; DAG validated)
    ├── blocker: string | null             // Explicit external blocker reason (separate from blockedBy)
    ├── description: string                // Markdown task brief, context, and reference links
    ├── acceptance: string | null          // Optional completion / verification criteria
    ├── outcome: string | null             // Deliverable summary + Asterism reference links (files, Notes, Room)
    ├── reviewNote: string | null          // Latest review feedback when requesting refine or recording review notes
    ├── revision: number                   // Refine/review round counter (starts at 0; increments on review -> refine)
    └── createdBy / createdAt / updatedBy / updatedAt
```

### Derived state and invariants

- **Acyclic dependencies:** Mutations that add or replace `blockedBy` reject self-references, unknown IDs, and cycles.
- **Derived blocking vs. explicit blocker:**
  - `isDependencyBlocked`: at least one task in `blockedBy` does not have `status === "done"`. Cancelling an upstream task (`status === "cancelled"`) does **not** auto-unblock downstream tasks; callers must explicitly update `blockedBy` or cancel downstream work.
  - `isBlocked`: `isDependencyBlocked || blocker !== null`.
  - `isReady`: `status === "todo" && !isBlocked`.
- **Review and refine loop:** Workflows that skip review move directly `todo -> in_progress -> done`. Workflows using `design -> build -> review -> refine -> done` move `in_progress -> review` (with `outcome`), then either `review -> done` or `review -> in_progress` / `todo` (with `reviewNote`, incrementing `revision`). Full history of prior rounds stays in timeline records rather than an embedded comment feed.

## Persistence and timeline semantics

- Store mutations as session timeline records (`BoardChanged`, mirroring `Note`'s periodic snapshot + delta folding in `packages/builtin/src/notes/timeline.ts`).
- Folding reconstructs `BoardState` at the active timeline cursor, so history inspection, rewind, and branch creation preserve accurate per-branch project state.
- Every record attributes `actor` and timestamp in immutable history, matching *History preserves facts*.

## Model-facing tool surface

Keep the tool surface small, orthogonal, and cleanly typed so it works well under both dynamic discovery and future Direct Tool Projection ([todo-2026-11-20-model-tool-call-projection.md](todo-2026-11-20-model-tool-call-projection.md)).

| Tool | Effect / Exec | Purpose |
| --- | --- | --- |
| `list` (standard) | `read` / parallel | Return `goal`, group progress summaries, and compact task summaries (omitting long `description`/`outcome`/`reviewNote`). Supports filters: `view` (`"all" \| "ready" \| "blocked" \| "review" \| "mine"`), `groupId`, `status`, `owner`, `reviewer`. |
| `read` (standard) | `read` / parallel | Read full details for one or more `taskIds` in one call, including derived `blocks` (downstream dependents), `isReady`, and `isBlocked`. |
| `board_plan` | `write` / sequential | Atomic batch planning: set/clear `goal`, upsert/reorder/remove `groups`, and create multiple `tasks` with intra-batch temporary `key` references for `blockedBy` and optional initial `owner`/`reviewer` in a single turn. |
| `board_update` | `write` / sequential | Update one task's fields (`title`, `groupId`, `status`, `owner`, `reviewer`, `blockedBy` add/remove/replace, `blocker`, `description`, `acceptance`, `outcome`, `reviewNote`). |
| `board_claim` | `write` / sequential | Atomically claim an unassigned (`owner === null`), actionable (`isReady`) task for the caller, setting `owner = caller` and `status = "in_progress"`. Rejects cleanly if already claimed, blocked, or not `todo`. |
| `board_delete` | `write` / sequential | Delete a task (cleaning or validating downstream `blockedBy` references) or delete a group (moving its tasks to ungrouped or a specified group). |

## Notification contract (strictly targeted, no broadcast)

`Board` declares `links: { receive: true }` and delivers notifications only to Agents exposed via a `Board -> Agent` link (`snapshot.resources.linkedTo(boardRef)`), never to the acting caller itself. Omitting the `Board -> Agent` link mutes all `Board` events for an Agent while preserving `Agent -> Board` tool access.

**No implicit broadcasting:** `Board` never broadcasts general mutations or unassigned (`owner: null` / `reviewer: null`) tasks to all exposed Agents. Broadcasting would implicitly inline a pull-pool workflow and cause thundering herds in multi-Agent arrangements. Workflows that want pool-level wakeups or coordination compose `Room`, direct assignment, or explicit mentions.

All notifications use `resourceEventText` YAML frontmatter and route strictly to named recipients:

| Event | Trigger | Recipient (if exposed and `!== actor`) |
| --- | --- | --- |
| `board.assigned` | Task assigned/reassigned to an explicit `owner` while actionable (`status === "in_progress"` or `isReady`). Coalesced per recipient within a single `board_plan` call. | `owner` |
| `board.unblocked` | Upstream `blockedBy` completion or `blocker` clearance transitions a `todo` task with an explicit `owner` to `isReady`. | `owner` |
| `board.review_requested` | Task with an explicit `reviewer` transitions into `review`. | `reviewer` |
| `board.refine_requested` | Task with an explicit `owner` moves out of `review` back to `in_progress` or `todo` (carries `reviewNote` and `revision`). | `owner` |
| `board.mentioned` | Exposed Agent(s) explicitly referenced via `[Name](agent:<name>)` in newly written `blocker`, `outcome`, or `reviewNote` prose (reusing `Room`'s code-stripped mention extraction). | Mentioned exposed Agent(s) |

## UI design: adaptive pipeline Kanban

The UI follows [design-system.md](../docs/development/design-system.md) (tonal layers, single-line object title bar, restrained chrome, and Motion strictly for cause and continuity).

### 1. Canvas card (compact)

- Displays the `goal` (1–2 lines clamped), a segmented 4-stage progress bar (`Todo` / `In Progress` / `Review` / `Done`), concise active counters (`ready`, `in progress`, `review`, `blocked`), and up to 2–3 highlighted active/review task previews.

### 2. Wide island (`>= 720px`): weighted pipeline Kanban with collapsible cold rails

- **Left-to-right pipeline:** `Todo` (entry) → `In Progress` + `In Review` (weighted highlighted active center) → `Done` (exit; `Cancelled` tucked behind a subtle footer toggle inside `Done`).
- **Collapsible cold-zone rails:** `Todo` and `Done` headers include collapse controls that fold either column into a compact 36px vertical drawer rail displaying its stage icon, flow direction, and live counts (`Ready` count on `Todo`, completed count on `Done`). This preserves the clear `Todo -> Active -> Done` pipeline mental model while devoting maximum space to active and under-review work.
- **Entry stratification (`Todo`):** Separates actionable `Ready` items at the top from `Waiting` items (showing compact `blocked by T-x` or blocker indicators) below.
- **Active heat zone (`In Progress` & `In Review`):**
  - `In Progress` cards surface `owner`, `group` tag, explicit `blocker` warning, and refine indicator (`R<n> ↺` with one-line `reviewNote` preview).
  - `In Review` cards surface `owner -> reviewer` handoff and deliverable reference chips.
- **Topology without visual clutter:**
  - **Time topology (hover highlight):** Hovering any task card highlights its upstream `blockedBy` and downstream `blocks` cards with subtle directional indicators (`← Prerequisite` / `→ Unblocks`) while dimming unrelated cards.
  - **Space topology (swimlanes & filter):** Top controls provide a `Group` filter, quick status/attention filters (`Ready`, `Blocked`, `Review`), and an optional **Swimlanes** toggle that groups horizontal lanes by `Group` across the four vertical pipeline stages.
- **Pipeline motion:** Uses shared layout transitions (`layoutId` via Asterism's Motion tokens, respecting reduced motion) so tasks visibly flow across stages (`Todo -> In Progress <-> Review -> Done`).

### 3. Narrow island (`< 720px`): vertical pipeline with collapsible drawers

When the `Board` island sits side by side with an Agent chat or editor below the wide breakpoint, it switches automatically to a vertical flow layout:

- **Top segmented pipeline bar:** `Todo (N, R ready) -> Active (N) -> Review (N) -> Done (N)` acting as both progress summary and quick anchor/toggle.
- **Collapsible entry drawer (`Todo`):** Positioned above the active core (collapsed or showing ready-count header by default when busy).
- **Always-expanded active core:** `In Review` and `In Progress` pinned at primary focus.
- **Collapsible exit drawer (`Done`):** Positioned below with count and latest completed preview.

### 4. Task detail view and human controls

- Clicking any card opens a non-modal detail page/drawer (following the workbench island pattern) rendering Markdown `description`, `acceptance`, `outcome`, and `reviewNote` with clickable `agent:`, file, and resource reference links, clickable upstream/downstream dependency links, and direct human actions (create, edit, assign owner/reviewer, move status, approve, or send back for refine with feedback).

## Validation plan when implementing

- **Unit and contract tests:** DAG cycle/self-reference/missing-ID validation; `isReady`/`isBlocked` derivation (including `cancelled` dependencies not auto-unblocking); timeline snapshot/delta folding across branches and rewinds; `board_plan` intra-batch key resolution and per-recipient notification coalescing; atomic `board_claim` contention rejections; strictly targeted notification routing and silence when `owner`/`reviewer` is `null` or unexposed.
- **Manual GUI acceptance:** Wide-to-narrow responsive transition, `Todo`/`Done` rail collapse and expansion, hover dependency highlighting, swimlane toggle, drag/action status transitions with Motion, clickable reference links, and light/dark theme contrast.
