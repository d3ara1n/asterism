# Reactor: one independent Agent turn per input

Filed: 2026-12-22 · [Unattended agentic workflows](epic-2026-12-22-unattended-agentic-workflows.md)

**Open: manual acceptance pending.** A Reactor is a persistent workbench resource. Choose a role, model and thinking level and connect resources as for an Agent. Router is one possible role. A role can instead handle a request locally or decide that no action is needed. There are no built-in routing rules or required destinations.

## One input, one run

- Accept attributed messages and resource events through direct send, Chat, Conversations, Timer, Alarm, Todo List and Project Board owner and reviewer events. A Reactor can use Room and Mesh tools without joining either directory. Neither mentions nor Mesh messages deliver work to it.
- Record the input before queueing. Start runs in arrival order up to a positive concurrency limit (default four). Each run gets one noninteractive [Agent engine](../packages/builtin/src/agent/agent.ts) turn, potentially many model requests and tool batches. Never steer an active run or continue it manually.
- Keep full session evidence under the Reactor's identity, grouped by run ID. Isolate the whole projection, including [context maintenance](../docs/development/context-maintenance.md), from other runs. Shared resources are still shared. Sending a reply is an explicit action; a later report is another input.

## Workbench experience

Show a list of runs, not a conversation. Each row has the input source on the left, a short model-written account in the middle, and stacked tool avatars with a count of additional distinct tools on the right. Use the last visible text of the run's final reply without a second summarization request or a mechanical paraphrase of tool names. No composer, drafts or steps HUD. Keep `update_steps` as a tool.

Make all active runs and queued inputs visible. Let the user stop a run and inspect its recorded execution. Show actual failure or cancellation even when the model supplied no summary. The model's account is for readers; tool outcomes and run status remain independently inspectable.

## Manual acceptance

- [ ] Use an isolated workbench with real message and event sources. Compare the same input handled locally and handed off under different roles. Verify source attribution, explicit replies and a later report starting a fresh run.
- [ ] Overlap multi-request runs and exceed the limit. Check FIFO starts, independent live output, failure, and cancellation of both running and queued work. Review rows with zero and many calls and open the recorded tool outcomes and reports.
- [ ] Inspect model input after pruning and native compaction for cross-run leakage. Retrieve each run through Session Manager history and search, including trace records. Check that viewing completed work leaves it unchanged.
- [ ] Shut down with active and queued work. Confirm the saved inputs appear interrupted on reopening. Navigate history across a run and verify that neither reopening nor navigation resubmits work or repeats effects.
