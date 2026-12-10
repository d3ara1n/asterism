# Subagent compression and tool exclusion review

Disposition on 2026-12-09: Closed and archived after `cb488c0b` shipped automatic linear in-memory pre-request subagent compression (with `audit.jsonl` checkpoints and `compressing` activity status) and excluded `get_agent_state`, session-level resource/title tools, and creation tools from the subagent tool catalog.

Subagent execution in `packages/builtin/src/subagents/execution.ts` runs its own message loop under a `SubagentPool` resource without interactive prompts (`interactive: false`). Two gaps were identified during the design of Agent steps and deferred for follow-up work.

## Context compression for subagents

Subagents accumulate `messages` directly in memory across requests in `execution.ts` and do not currently integrate context compression (`packages/builtin/src/agent/compression.ts`). Long-running delegated tasks can therefore grow until they hit the model's context window without compaction.

Items to resolve when adding subagent compression:

- Reuse or adapt the compression planning, triggering, and summarization flow from `packages/builtin/src/agent/compression.ts` for pool-hosted subagent runs, where history lives in the subagent's in-memory `messages` and audit log rather than an independent Agent timeline.
- Decide how compressed checkpoints appear in the subagent audit log and task activity/detail views, and how usage accounting records compression requests under the delegated run.
- Confirm that structured progress signals (such as `update_steps` calls) remain part of the serialized conversation input fed to summarization.

## Review excluded top-level tools

`packages/builtin/src/subagents/execution.ts` currently sets `interactive: false` (which filters `requiresInteraction` tools) and excludes only `["resource_create", "creation_list", "creation_inspect"]` via `tools.exclude`.

Audit all registered top-level tools against subagent semantics and decide whether each should be available, excluded from the tool catalog, or rejected at runtime:

- `get_agent_state`: currently visible in the catalog but rejects at runtime because pool-hosted subagents execute under a `SubagentPool` rather than an independent `Agent` resource.
- `session_name` and `session_rename`: confirm whether delegated subagents should be able to read or mutate the shared session title.
- Other builtin and plugin top-level tools (for example, `ask_user` interaction gating, resource/catalog inspection, `update_steps`, and shell/model tools): verify that non-applicable tools are excluded cleanly rather than consuming tool-catalog tokens only to fail when called.
