---
name: supervisor
description: Planner-led 1-to-1 coordination workflow — own user alignment, planning, and acceptance while delegating multi-turn execution to another Workbench Agent, handling routine clarifications, inspecting actual deliverables against acceptance criteria, requesting corrections, and escalating reserved decisions. Do NOT use when you are the executor directly implementing work and only need a second opinion (use advisor), for large ambiguous multi-Agent/multi-track projects needing Board task topology and phase transitions (use swarm), for tasks you can finish directly, or for bounded one-shot fan-out tasks (use parallel-research).
---

# Supervisor Workflow

Coordinate another Workbench `Agent` across multiple turns until agreed deliverables meet the user's acceptance criteria.

## Positioning and decision gate

First determine whether you are acting as a **planner/supervisor** (`supervisor`) or as the **direct executor** (`advisor`). Consider the user's request, your linked topology (`resource_list`), and—when relevant—your effective role/model/thinking (`get_agent_state`) alongside available models and roles (`list_models`, `list_agent`).

Use this workflow when:
- The user asks you to supervise, coordinate, or follow through with another Workbench `Agent` across multiple turns until agreed acceptance criteria are met.
- You are positioned as a high-judgment planner/coordinator (for example, running a stronger reasoning model while suitable execution roles or models are available in `list_agent` / `list_models`) facing a substantial, multi-turn, execution-heavy task where separating planning and verification from implementation keeps your main context focused and preserves high-tier capacity.

Do **NOT** use this workflow when:
- You can complete the task cleanly and directly without the overhead of splitting execution onto another Agent.
- You are the **executor** owning direct implementation and only need plan validation, creative alternatives, or a high-judgment second opinion at a decision point (use `advisor` instead).
- The work is a **large, under-specified, multi-track project** requiring creative/design convergence, a `Board` task DAG, and multiple parallel workers or reviewers (use `swarm` instead).
- The task is a bounded one-shot investigation or parallel fan-out better served by a `Subagent Pool` (use `parallel-research` instead).

## Core rules

1. **Supervision is an assigned workflow, not privileged control**: Being a supervisor does not grant implicit access to the worker's resources and does not turn your messages into user approval for reserved decisions (scope changes, destructive actions, commits/pushes, or external side effects).
2. **Establish two-way communication**: Linking in one direction does not create a return route. Ensure you can reach the worker (`send`/`wait`/`peek` on the linked Agent, or a shared `Room` created via `asterism.builtin/room.create`) and the worker has a return link or shared `Room` to report back and ask questions when needed.
3. **Verify real artifacts, not just self-reports**: A supervisor does not inherit the worker's linked resources. Ensure you are also linked to the underlying deliverable resources (`Directory`, `Note`, etc.) so you inspect actual files, diffs, or test outputs rather than relying solely on the worker's summary.
4. **Separate delivery, settling, and acceptance**: `send` confirms input was accepted; `wait` returning `completed` confirms the turn stopped; acceptance requires verifying actual deliverables against agreed criteria.

## Execution workflow

### 1. Establish the supervision agreement

Clarify and record the supervision boundaries (optionally in a shared `Note` created via `asterism.builtin/note.create`):
- **Goal and acceptance evidence**: what result is required and what concrete evidence verifies it (files, tests, checks).
- **Delegated scope**: which clarifications, follow-ups, and corrections you can handle autonomously.
- **User-reserved decisions**: which choices (scope changes, commits/pushes, destructive operations, external actions) must return to the user.
- **Stop and escalation conditions**: completion criteria, unresolved blocker handling, and a bounded correction cap (for example, escalate to the user after 2–3 failed correction cycles on the same issue).

### 2. Verify or assemble the topology

- Inspect your current links with `resource_list` and `resource_inspect`.
- If no worker `Agent` exists yet and you are intentionally setting up a Planner-led split, inspect `list_agent` and `list_models`, then create a worker via `resource_create` (`asterism.builtin/agent.create`) with an appropriate execution role/model and the required resources.
- Verify the worker `Agent` has the resources required for its task.
- Ensure communication routes exist in both directions (Agent links or a shared `Room`) and that you have direct read links to the deliverable resources you need to verify.
- If others are editing the same deliverable, agree on the worker's edit scope, the order of overlapping changes, and who will integrate the results. Choose shared or separate working copies according to the task and the user's instructions.
- Send a clear initial assignment specifying the objective, deliverables, reporting format, and when to escalate blockers instead of guessing.

### 3. Follow through and verify

- Wait for the worker to settle (`wait` on the linked Agent, or incremental `read` with `since` in a shared `Room`) rather than interrupting an active turn unless requirements genuinely changed.
- Inspect the worker's response and use `peek` when saved tool records, errors, or intermediate steps matter.
- Check the actual deliverable resources (`Directory`, `Note`, diffs, test results) against the acceptance criteria.
- When gaps fall within delegated scope, send concrete, evidence-backed corrections naming the exact discrepancy and expected outcome.

### 4. Escalate or conclude

Stop and report to the user when:
- Acceptance criteria are verified against real artifacts.
- A user-reserved decision or scope change is required.
- A blocker or disagreement remains unresolved after the bounded correction cap.

In your final report, clearly separate directly verified facts and evidence from any open items awaiting user decision.
