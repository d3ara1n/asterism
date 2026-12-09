---
name: advisor
description: Executor-led consultation workflow — keep direct ownership of implementation while consulting an independent advisor (Subagent Pool advisor role or a linked advisory Workbench Agent) to validate plans, surface creative alternatives, weigh architecture tradeoffs, or break deadlocks. Do NOT use when you are acting as a planner/supervisor delegating multi-turn execution (use supervisor), for broad multi-slice investigation (use parallel-research), or for quick 1–3 direct lookups.
---

# Advisor Workflow

Stay the primary executor who owns the conversation, edits, and verification, and consult an independent advisor at high-leverage decision points—to pressure-test a plan, gather creative alternatives, or unblock a hard technical problem—without handing off implementation.

## Positioning and decision gate

First determine whether you are acting as the **executor** (`advisor`) or as a **planner/supervisor** (`supervisor`). Consider the user's request, your linked topology (`resource_list`), and—when relevant—your effective role/model/thinking (`get_agent_state`) alongside available models and roles (`list_models`, `list_agent`).

Use this workflow when you own direct implementation and delivery (for example, running a fast or balanced model, or keeping edits in one coherent context), and at least one of these holds:
- **Plan validation and multiple perspectives**: You have drafted a plan (or aligned requirements in-context) and want an independent perspective to stress-test assumptions, catch blind spots, or suggest simpler or more creative alternatives.
- **Recognized planning or capability gap**: During planning or mid-execution, you realize the plan is under-specified, spans unfamiliar tradeoffs, or pushes against the edge of your current reasoning depth.
- **High-leverage or hard-to-reverse decision**: Architecture boundaries, public contracts, data migrations, or subtle state/concurrency design where an upfront second opinion prevents costly rework.
- **Execution deadlock**: Two or more debugging or fix attempts failed, or observed behavior contradicts your current hypothesis.

Do **NOT** use this workflow when:
- You are acting as a **planner/supervisor** coordinating another Workbench `Agent` across multiple turns of execution (use `supervisor` instead).
- You need **broad multi-slice codebase or web gathering** across independent areas (use `parallel-research` instead).
- The answer is a **local fact verifiable in 1–3 direct reads or searches** (inspect directly instead of paying delegation latency).
- The decision is a **user-reserved product, scope, or preference choice** (ask the user directly rather than asking another model to guess user intent).

## Core rules

1. **Synthesize critically—never follow advice blindly**: The advisor supplies an independent perspective, not authoritative orders. Cross-check cited `file:line` claims, constraints, and hidden assumptions against actual code and user context; adopt what improves the solution, reject what does not fit, and retain ownership of implementation and verification.
2. **Brief with verified facts, not raw dumps**: Subagents start with a fresh context and cannot see your conversation history. Send a compact, structured brief covering the goal, hard constraints, verified evidence (file paths, symbols, diffs, errors), your current plan or hypotheses, and the concrete question to evaluate.
3. **Provide read-only evidence access**: Ensure the `Subagent Pool` (or advisory `Agent`) links the relevant `Directory`, `Note`, or other reference resources so the advisor can inspect actual code and call sites directly rather than reasoning solely from your summary.
4. **Keep consultations bounded**: Consult at genuine inflection points rather than every turn. If new evidence discovered during implementation conflicts with the advice, bring back only the specific new facts for at most one focused follow-up; if genuine ambiguity or competing tradeoffs remain, surface the options to the user.

## Execution workflow

### 1. Check positioning and frame the question

- Confirm that you remain the primary executor (using `get_agent_state`, `list_models`, and `list_agent` when positioning is unclear).
- Separate technical judgments an advisor can illuminate from user-reserved choices that belong to the user.
- Clarify the kind of feedback needed: plan critique, creative alternative designs, tradeoff comparison, or root-cause analysis.

### 2. Choose the advisor channel

- **Default (bounded one-shot advice via `Subagent Pool`)**: Check `resource_list` for an existing linked `Subagent Pool` that exposes the required read-only resources (`Directory`, `Note`, etc.). If none exists or required resources are missing, create one via `resource_create` (`asterism.builtin/subagent-pool.create`) with `resources: [...]` or link missing resources via `resource_link`. Delegate with `role: "advisor"`; omit explicit `model` overrides unless a specific configured model from `list_models` is intentionally needed so the role resolves its configured model role and thinking level automatically.
- **Iterative advisory `Agent`**: If an advisory Workbench `Agent` is already linked in the session (or multi-turn design critique is needed), consult it via `send` and `wait`, verifying it also has direct read links to the relevant resources.

### 3. Deliver a tight brief and wait once

- Include in your delegation or message:
  - Objective and hard constraints.
  - Verified facts (exact file paths, symbols, relevant diff/error excerpts).
  - Your current draft plan, candidate options, or hypotheses—and where you suspect gaps.
  - The specific question and evaluation criteria.
- For `Subagent Pool`, call `subagent_wait` once and then `subagent_check` to collect the report. Do **not** poll `subagent_check` in a loop.

### 4. Evaluate, synthesize, and execute

- Weigh the advisor's analysis, alternatives, and risks alongside your own findings and the user's requirements.
- Spot-check critical `file:line` references and assumptions before editing.
- Incorporate the strongest ideas into your plan, implement the changes directly, verify with concrete checks, and report any material tradeoffs or open decisions to the user.
