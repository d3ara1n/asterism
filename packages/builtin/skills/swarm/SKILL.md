---
name: swarm
description: Multi-phase, multi-Agent orchestration workflow for large, under-specified, or cross-discipline projects (for example, building or extending a software system, or conceiving and producing a software promo video) where the user provides high-level intent and expects the team to align only hard constraints, autonomously design and iterate details, weave a Board task DAG, coordinate parallel workers and reviewers, and deliver verified results. Do NOT use for tasks you can finish directly, clear 1-to-1 delegation (use supervisor), executor-led second opinions (use advisor), or bounded one-shot read-only fan-out (use parallel-research).
---

# Swarm Workflow

Orchestrate a flexible, multi-phase team of Asterism `Agent`s, `Note`s, `Board`s, and (when helpful) `Room`s to turn a brief, high-level, or ambiguous user goal into verified deliverables—without overwhelming the user with micro-decisions.

## Positioning and decision gate

Use this workflow when **multiple** of these apply:
- **High scope or multi-discipline work**: The project spans distinct parallel tracks or specialties (for example, product/UX design + backend + frontend + QA, or creative direction + storyboarding + motion/asset production + audio/cut review).
- **Ambiguous brief with large creative/design freedom**: The user states the high-level goal but expects the team to invent concrete designs, layouts, scripts, or architecture rather than specifying every detail.
- **Multi-stage execution**: Work benefits from separating early discovery/design from scaled parallel execution and `build -> review -> refine -> done` verification on a `Board`.

Do **NOT** use this workflow when:
- You can finish the task cleanly on your own without multi-Agent coordination overhead.
- Scope and acceptance are already clear and only **one** worker Agent is needed (use `supervisor` instead).
- You own direct implementation and only want an independent second opinion at a decision point (use `advisor` instead).
- The work is a bounded, one-shot read-only investigation or multi-angle review (use `parallel-research` instead).

## Decision tiering: what to ask vs. what to own

Separate every unknown into three tiers so the user makes only high-leverage calls:

1. **Tier 1 — Hard constraints (align upfront, once)**: Choices that define success or are expensive to reverse (target audience, core goal/message, hard platform or tech-stack constraints, language, duration/scope limits, external/destructive boundaries). Ground yourself in existing materials first, then ask at most **3–5 focused questions** with recommended defaults. Skip if already specified.
2. **Tier 2 — Creative direction and architecture blueprint (propose, don't interrogate)**: Overall concept, narrative/storyboard, information architecture, visual tone, and module structure. Never ask an open-ended *"what do you want?"* when the user hired the team to invent it. Have the Swarm produce a concrete, opinionated blueprint in a shared `Note` (1 strong recommendation, or 2 contrasting directions when genuinely subjective) and offer **one concise approval gate** before heavy production—unless the user explicitly grants end-to-end autonomy.
3. **Tier 3 — Implementation and micro-design details (100% Swarm-owned)**: Individual page layouts, spacing, helper abstractions, scene transitions, micro-copy, test cases, and `review <-> refine` iterations. Resolve these internally without interrupting the user.

## Core principles and flexible knobs

### Invariants
1. **Ground before asking**: Inspect linked `Directory`, `Note`, `Manual`, or `Web` context before asking the user questions.
2. **Durable state over chat memory**: Freeze agreed specs, scripts, and contracts in `Note`s; track execution state, dependencies, owners, reviewers, and deliverables on a `Board`.
3. **Verify real artifacts**: Acceptance requires inspecting actual files, diffs, builds, tests, or rendered outputs—never self-reports alone. Cap `review <-> refine` loops (typically 2–3 cycles per task) before re-planning or escalating.
4. **Minimal visibility and explicit notification routing**: Give each Agent links only to the resources its role needs (`resource_link`). `Board` notifications are strictly targeted to explicit `owner`, `reviewer`, and `[Name](agent:<name>)` mentions (URL-encode spaces as `%20` when titles contain spaces) for Agents exposed to the Board (`Agent -> Board`, via `expose_self: true` or `resource_link`); omit `Agent -> Board` exposure for any Agent that should remain muted while keeping `Board -> Agent` links for tool access.

### Adaptive knobs (tailor to the project)
- **Design `Room` toggle**: Use a design `Room` for ambiguous or creative briefs; skip directly to `Note` + `Board` when requirements are already well-specified.
- **User gate density**: Default to **1 Tier-1 alignment + 1 Blueprint check**; drop mid-flight gates when the user explicitly requests end-to-end autonomy (rely on an internal Critic/Reviewer Agent instead); add a pre-integration gate for high-risk repo changes.
- **Execution choreography** (mix and match per phase):
  - *Pure `Board` direct-assign* (default for clear division of labor): Spawn focused Workers and optional Reviewers, assign explicit `owner`/`reviewer` on `Board` tasks, and let `Agent -> Board` targeted events (`board.assigned`, `board.unblocked`, `board.review_requested`, `board.refine_requested`) drive the pipeline with zero Room chatter.
  - *Self-claiming worker pool*: For many homogeneous tasks (for example, 10 scenes or 12 screens), leave `owner` unassigned and have each Worker pull the next task via `list(view: "ready")` + `board_claim`.
  - *Hybrid `Board` + sync `Room`*: Keep a lightweight sync `Room` only when parallel Workers must negotiate evolving interfaces.
- **Domain-adaptive roster**: Inspect `list_agent` and `list_models` and compose roles that fit the domain—do not force a fixed engineering template onto creative work:
  - *Software build / extension*: e.g. `Architect`, `UX/UI Designer`, `Backend/Frontend Workers`, `Reviewer/QA`.
  - *Software promo video*: e.g. `Creative Director / Scriptwriter`, `Visual & Motion Designer`, `Technical Producer` (Remotion / FFmpeg / capture pipeline), `Scene Workers`, `Final Cut Reviewer`.
  - *Deep research / deliverable*: e.g. `Research Lead`, `Domain Analysts`, `Fact-Checker / Editor`.

## Modular five-phase workflow

### Phase 0: Ground facts and align Tier 1 constraints

- Inspect your current topology (`resource_list`), role/model catalog (`list_agent`, `list_models`), and available source materials (`Directory`, `Note`, `Web`). Use `parallel-research` via a `Subagent Pool` when rapid multi-slice grounding saves time.
- Ask the user **only** the missing Tier 1 hard constraints (with recommended defaults) via `ask_user` or a short message. Record the agreed constraints, autonomy zone, and Definition of Done in a shared `Note` (`asterism.builtin/note.create`) when the project is substantial.

### Phase 1: Discovery and blueprint convergence (optional `Room`)

Skip or compress to a single `advisor` check if the design is already concrete.

- Create a design `Note` (living spec, storyboard, or RFC) and a `Room` (`asterism.builtin/room.create`).
- Spawn 2–3 complementary specialist `Agent`s (`asterism.builtin/agent.create`) linked to the `Room`, design `Note`, and read-only source materials.
- Run a **bounded** 2–3 round collaboration in the `Room` using `[Name](agent:<name>)` mentions:
  1. **Diverge**: Propose concrete concepts/architectures grounded in actual materials.
  2. **Critique & feasibility check**: Stress-test assumptions, taste, and technical feasibility.
  3. **Converge**: Consolidate the chosen design into the `Note`.
- Present a crisp executive summary of the `Note` to the user for Blueprint approval (or verify internally with a Critic Agent when end-to-end autonomy was requested).

### Phase 2: Reconfigure team and weave the `Board` topology

Treat the move from design to execution as a clean phase boundary:

1. **Freeze specs in `Note`(s)** so implementation Workers do not depend on long brainstorming transcripts.
2. **Retire or unlink design-only resources when no longer needed**: Disconnect design `Room` / specialist Agents from active execution routes (or remove finished temporary Agents) so they do not receive unsolicited wakeups; their history remains preserved on the session timeline.
3. **Create a `Board` (`asterism.builtin/board.create`) and weave the Space × Time topology in one `board_plan` call**:
   - Use **`groups`** for parallel tracks/workstreams (space topology) or phases.
   - Use **`tasks`** with intra-batch `key`s and **`blockedBy`** edges for ordering (time topology). For high-risk creative or UI projects, place a small **style/prototype validation task** early in the DAG so downstream scenes/pages build on a verified look and structure.
   - Define what each parallel task may change. Order conflicting edits with `blockedBy` and assign responsibility for integrating and verifying the combined result.
   - Give every task concrete **`acceptance`** criteria and link the spec `Note` in `description`.
4. **Assemble execution Workers (and optional dedicated Reviewer)**:
   - Choose models/roles deliberately across tiers (strong reasoning for planning/review, balanced execution for Workers, optional `Subagent Pool` linked to Workers for fast parallel sub-tasks).
   - Link each Worker only to the resources it needs (`Board`, spec `Note`, its `Directory`/`Terminal`/MCP tools). Choose shared or separate working copies according to the task and the user's instructions.
   - Wire `Agent -> Board` exposure links only for Agents that should receive targeted `Board` notifications (while keeping `Board -> Agent` links for tool access).

### Phase 3: Parallel pipeline execution (`Build <-> Review <-> Refine`)

- Drive tasks across `todo -> in_progress -> review <-> in_progress (refine) -> done`:
  - Workers execute assigned or claimed (`board_claim`) tasks, record concrete deliverables and file/`Note` references in `outcome`, and move tasks to `review` (or `done` when no review step is needed).
  - Reviewers inspect real deliverables against `acceptance` and either approve (`status: "done"`, unlocking downstream `blockedBy` tasks) or request refine (`status: "in_progress"` with actionable `reviewNote`).
- **Handle blockers and dynamic discovery**:
  - When a Worker hits an unexpected prerequisite or ambiguity, it records `blocker` (mentioning `[Lead](agent:<LeadTitle>)` when Lead intervention is needed) or adds a discovered dependency task on `Board`.
  - Lead handles routine re-planning autonomously; escalate to the user only for Tier 1 scope changes, unresolvable blockers after bounded retries, or user-reserved external/destructive actions.

### Phase 4: Integration, verification, and executive handoff

- Complete the integration tasks on the `Board`. Run the relevant checks on the combined changes or inspect the assembled document or rendered video.
- Verify the final result directly against `Board.goal` and all `acceptance` criteria. Release temporary resources once their work is complete and the deliverables are preserved.
- Deliver a concise final report to the user containing:
  - Direct links to final deliverables, the completed `Board`, and key spec `Note`(s).
  - Directly verified checks and evidence (clearly separated from any unverified items).
  - A brief summary of major autonomous creative/design decisions made by the Swarm so the user can easily request targeted tweaks or branch an alternative direction.
