# Reactivate a finished subagent through steering

Filed: 2026-12-21. Status: deferred design work. No change to the current one-shot delegation contract.

## Goal

Let a coordinating Agent send a new instruction through `subagent_steer` to a previously successful or failed subagent and continue its conversation. The same investigator could answer a follow-up question, or finish work after a provider outage, without the coordinator reconstructing the investigation. Continuation is an explicit new turn, not an automatic replay of the previous assignment or its tool calls. Keep the shared work-request and context-maintenance retry policies.

## Starting point

The [pool contract](../packages/builtin/src/subagents/contract.ts) binds a task to one delegation. The [pool service](../packages/builtin/src/subagents/service.ts) accepts steering while queued or running, fills the delegation outcome once, and releases the job on completion. The [pool execution adapter](../packages/builtin/src/subagents/execution.ts) supplies a [memory timeline](../packages/builtin/src/subagents/timeline.ts) and a temporary content scope to the [shared Agent](../packages/builtin/src/agent/agent.ts). Both are scoped to a single run. Keeping the response blocks alone would lose delivered inputs, maintenance decisions, and access to attachments. The [diagnostic audit](../docs/development/subagent-pool.md#identity-and-audit) is temporary and can be incomplete.

Recheck the shared [context projection and maintenance](../docs/development/context-maintenance.md) before designing retention. A resumable conversation needs the ordered facts from which the next request is projected, including delivered steering, tool submission and outcome facts, pruning decisions and checkpoint boundaries. Keep these separate from live execution buffers, cancellation handles and pool slots.

## Decisions before implementation

- **Identity and history.** Consider a stable pool-local conversation identity with a distinct execution per activation. Append the new instruction and execution without reopening a completed `Delegation` or changing its report. Specify how existing task IDs, run IDs, references and earlier reports resolve on the current history path.
- **Lifecycle and storage.** Decide whether availability spans only a live pool, session sleep, or application restart. Define retention and release of conversation records and attachment content, including pool removal. Specify what the caller sees if continuation is unavailable. Any persisted format change needs a versioned migration decision.
- **Steering and observation.** Keep steering an input to queued and running work. Define its effect during finalization, on successful and failed tasks, and separately on partial, cancelled or interrupted tasks. Specify the treatment of undelivered steering. Define which activation `check`, `wait` and `cancel` address; a completed wait must not silently attach to a later activation.
- **Execution.** Decide who can reactivate a task in a shared pool, which role and model settings apply, and how request and time budgets and usage are attributed. Re-enter the pool queue for new work. Capture current links and execution settings at request boundaries; past tool observations are not current resource state.

## Acceptance checks

- Continue a successful investigation and a failed run after a recorded side effect. The next request sees the follow-up and applicable prior evidence without resubmitting the original call. The earlier report and outcome remain independently readable.
- Continue after pruning and compaction. Retained tool references still identify the same exchanges, checkpoint boundaries still apply, and available attachments are readable under the chosen retention policy.
- Check isolation between concurrent conversations of the same role, steering around completion, and waiters observing different activations. An idle conversation holds no execution slot.
- Verify the agreed behavior across history navigation, pool disposal and restart with no diagnostic audit present. Update the tool contracts, user manual and engineering documentation together.
