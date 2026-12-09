---
name: parallel-research
description: Fan out bounded, read-only codebase investigation, multi-angle review, or external research across a Subagent Pool, then cross-check and synthesize findings. Do NOT use for quick 1–3 lookup questions, strictly sequential steps, interactive multi-turn work, or concurrent file-editing tasks (pair with git-worktree for concurrent writers).
---

# Parallel Research Workflow

Use a shared `Subagent Pool` to fan out disjoint, read-only investigation or review slices in parallel, then cross-check and synthesize the findings.

## Decision gate

Use this workflow when:
- An investigation splits cleanly into **2 or more independent read-only slices** (for example, surveying distinct codebase modules, researching multiple external topics/docs, or reviewing a change from separate angles) where parallel execution saves wall-clock time and keeps the main context focused.

Do **NOT** use this workflow when:
- The question only needs **1–3 direct tool lookups** (read/grep directly instead).
- Steps have **strict sequential dependencies** where later questions depend on earlier answers.
- The work requires **ongoing multi-turn interaction** or follow-through (use Workbench `Agent`s and `supervisor` instead).
- Tasks will **write files concurrently** in the same Git repository (use `git-worktree` to isolate writers).

## Subagent Pool mechanics to respect

- **Pool-scoped visibility**: Subagents only access resources linked to the `Subagent Pool`—they do not inherit the caller's links and cannot call `resource_create`.
- **Concurrency and budgets**: A pool executes up to **4 tasks concurrently** and queues any remainder; each subagent run has a finite request and duration budget, so keep each slice narrow and concrete.

## Execution workflow

### 1. Decompose into disjoint slices

Split the goal into 2–4 non-overlapping questions and choose an appropriate role from the available catalog for each slice:
- `explorer`: read-only codebase investigation (file locations, symbols, dependencies, structure, history).
- `researcher`: external documentation, web search, and reference gathering.
- `reviewer`: correctness, edge-case, security, performance, and maintainability review.
- `advisor`: architecture, design tradeoffs, and migration evaluation.

### 2. Ensure pool links and delegate up front

- Check for an existing linked `Subagent Pool` that already has the required read-only resources (`Directory`, `Web`, `Manual`, `Note`, etc.). If none exists or required resources are missing from the pool, create one via `resource_create` (`asterism.builtin/subagent-pool.create`) with `resources: [...]`, or link missing resources via `resource_link`.
- Submit all independent tasks in parallel via `subagent_delegate` **before** waiting.
- In each delegation prompt, specify:
  - The exact slice scope and read-only expectation.
  - Required evidence format (exact file paths, symbol names, line numbers, or source URLs).
  - An explicit instruction to report unknowns or unverified areas rather than guessing.

### 3. Wait once, then collect reports

- Call `subagent_wait` with all submitted task IDs. `subagent_wait` returns terminal states (not reports), and a failed task does not fail the wait.
- Do **not** poll `subagent_check` in a loop while tasks are running, and reserve `subagent_steer` for genuine requirement changes.
- Once `subagent_wait` returns, call `subagent_check` on each task ID to retrieve its outcome, usage, and final report.

### 4. Cross-check and synthesize

- Compare findings across reports and resolve any contradictions by spot-checking critical file paths or claims directly.
- Report failed, cancelled, or budget-exhausted slices transparently rather than filling gaps from memory.
- Present a concise, evidence-backed synthesis to the user (optionally saving durable reference notes to a `Note` via `asterism.builtin/note.create`).
