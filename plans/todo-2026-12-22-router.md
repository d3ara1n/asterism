# Router: one independent Agent turn per input

Filed: 2026-12-22 · [Unattended agentic workflows](epic-2026-12-22-unattended-agentic-workflows.md)

A Router is a persistent, model-backed workbench resource. Choose an Agent role, model and thinking level and connect resources as for a workbench Agent. The role supplies the working method. The Router can judge whether an issue matters, express the request in its own words, prepare a workspace through several tools, pass work on or take no action. It has no built-in classification rules, destination list or requirement to delegate.

## One input, one run

- Accept resource events and Agent messages with their source identities. Process accepted inputs serially in arrival order. An input arriving during execution waits for its own run; it neither steers the active turn nor joins its context.
- One shot means one complete Agent turn, not one model request. Preserve reasoning, tool results and normal context maintenance within that run. Use the usual request boundaries for configuration and resource visibility.
- End the run on completion, failure or cancellation. Keep the Router's identity, configuration, links and attributable session history. Start the next run without prior inputs, responses, tool exchanges, summaries or compaction checkpoints. Prior work can be consulted explicitly through available resources.
- A report arriving after a delegation is a new input. The Router need not remain busy waiting for the downstream work. Sending a Chat reply or a question is an explicit tool action, separate from the local run summary.

## Workbench experience

Show a list of runs, not a conversation. Each row has the input source on the left, a short model-written account of what the Router did in the middle, and stacked tool avatars with the total call count on the right. Use the run's own final output for the account, without a second summarization request or a mechanical paraphrase of tool names. No user-facing answer body, composer or drafts.

Make the active run and queued inputs visible. Let the user stop a run and inspect its recorded execution. Show actual failure or cancellation even when the model supplied no summary. The model's account is for readers; tool outcomes and run status remain independently inspectable.

## Implementation questions and checks

Reuse the [builtin Agent engine](../packages/builtin/src/agent/agent.ts). Compare the [Subagent execution adapter](../packages/builtin/src/subagents/execution.ts) for one-shot isolation, but retain workbench tools and persistent history. Check [context maintenance](../docs/development/context-maintenance.md), including native checkpoints outside the message projection. Filtering displayed messages alone does not isolate runs.

Trace [Chat](../packages/builtin/src/messaging/runtime.ts), [Alarm](../packages/builtin/src/schedules/runtime.ts) and Agent message delivery. Existing senders can select recipients by Agent kind. Decide how to expose Router recipients without giving them conversation input semantics. Specify what survives interruption for queued inputs and how an interrupted run appears; do not assume replay of earlier tool effects is safe.

Demonstrate a multi-request run with another input arriving midway. Inspect the next model request for isolation, including after compaction, and confirm both histories remain readable. Check the queue after failure and cancellation. Manually inspect the list with zero and many tool calls. Change the role to handle the same kind of event locally instead of forwarding it.
