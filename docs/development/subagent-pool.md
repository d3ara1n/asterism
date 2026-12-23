# Subagent Pool

The builtin Subagent Pool owns shared asynchronous tasks. Generic pending operation records preserve their submissions and final results independently of the private task timelines.

## Resource ownership

A Subagent Pool is a resource that owns independent, one-shot Agent executions. Agents and Reactors can share a pool through links. The pool accepts delegations, not Agent messages or events. Each executing task contains a single turn of the [shared Agent engine](agent-model.md). Individual subagents are addressed inside the pool and do not become workbench resources or separate sessions.

Resources linked to the pool determine what its subagents can access. Each request captures those links and holds the corresponding capabilities through its model response, tool batch, and cleanup. Submission does not borrow the submitting Agent's resources or inspect its configuration. Another linked pool is an ordinary available resource, so cross-pool delegation follows the same access rules as other resource operations.

The pool's task set is shared. Submission provenance explains origin without establishing private ownership. A linked consumer with the relevant tools can inspect or cancel another consumer's task. Changes by other consumers are normal shared-resource behavior.

## Execution contract

Agent discovery owns the role catalog and exposes each role's delegation allowlist without caller-specific filtering. Pool inspection exposes task state and capacity; its tools describe pool operations. Before creating a task, delegation resolves the calling role from tool caller identity and checks that role's allowlist against the target. A missing or unavailable caller role, unavailable target, or disallowed target produces a rejected operation. Policy denial names both roles and creates no task record.

Delegation tools capture role configuration using the existing tool request-capture hook. The response's tool batch uses that configuration, and the next request captures changes. This applies to Agents and Reactors delegating through a pool and to subagents delegating through another pool.

Delegation selects an AgentRole and supplies explicit task material. AgentRole supplies shared role instructions, a ModelRole reference, resource access policy, and subagent settings containing additional instructions and a budget. The subagent instructions append to the shared role instructions and define the delegated-task behavior and report requirements. A delegation can replace the role's model selection with an explicit model and thinking level; that pair is used as given without resolving the ModelRole. Otherwise resolution uses the selected ModelRole's configured model, then the default ModelRole's configured model, with the selected ModelRole's thinking level. An absent final model is an error. Execution failure does not trigger a retry with another model.

The role selection, model, and budget resolve when the run starts. Each subsequent request reads that role's current instructions and resource policy and captures its resource environment and prompt preparation inputs. The run ID identifies the task’s execution timeline; the pool-local task ID addresses the assignment. The pool supplies access and the role supplies instructions and policy. The request binding selects the captured timeline for tool calls, including calls from scripts. Subagent requests run noninteractively and exclude workbench self-inspection, resource-creation, link/rename/remove, and session-title tools from the model tool catalog. The budget bounds request count and duration; duration covers model requests and tool execution after queue admission (queue waiting does not consume it). Budgets apply only to subagent runs; Agents and Reactors do not use them.

Each contained Agent has a linear in-memory timeline. It records the initial background and task, delivered steering, observed link changes, responses with tool outcomes, pruning decisions and checkpoints. The first request establishes a baseline of incoming pool links. At later request boundaries the Agent appends attachment and detachment notices for changes since its last observation. A link added and removed between observations has no effect on that timeline. The pool's other tasks and the delegator's messages are not timeline sources.

Before work, the run invokes the shared [context maintenance](context-maintenance.md) policy. A large initial background can be summarized on its own while retaining the assignment. Successful maintenance appends a fact; it never rewrites the original responses. The next projection applies the selected checkpoint and pruning decisions. `context_recall` reads only removed exchanges and omitted attachments identified in that run's current projection. Maintenance uses the run's model, system instructions, tool declarations and time budget but does not consume its work-request budget.

All delegation is asynchronous. The pool accepts concurrent submissions and runs at most four tasks in parallel. Waiting is a separate cancellable operation over one or more task targets, without a timeout parameter. Cancelling a wait does not cancel its tasks. Reading a failed task or waiting for it to end can succeed as an operation even though the task failed.

Each task owns its execution timeline, queued input, temporary attachments, cancellation, and execution measurements. Steering appends explicit material to the input queue whether the task is queued by the pool or running; consumers do not need to know which. Requests consume the whole queue at their boundaries. Steering that arrives after the final response began, or when the run ends otherwise, is returned as undelivered with the result. Finished runs do not accept continuation or restart.

The final report is the last text block, and may be empty. Execution outcomes distinguish success, failure, cancellation, and partial completion from budget exhaustion. An interruption from cancellation or the duration budget outranks a thrown error, which outranks the loop's own result. Usage includes the resolved model and available measurements. External observation can expose the process without inserting it into the submitting Agent's conversation.

## Lifecycle and history

Busy protects timeline-dependent work. Pool execution remains an external process and does not acquire busy merely because it is running. Its requests retain resource capabilities independently. Ending the pool's lifetime cancels its work and waits for actual cleanup. Closing a view ends observation only. Active-work disposal feedback is independent of timeline protection.

A delegation itself is a persistent operation record. Acceptance publishes it at the actual submission position, with its identity and input. Completion fills the outcome into the same record without changing its identity, parent, submission time, or input. There is no separate completion position that can become unreachable on another branch.

Every selected path containing the delegation can read its completed result. A path before the delegation does not contain it. History navigation does not replay or restart its execution. Pending records whose execution was interrupted must be resolved as ended rather than left waiting for a nonexistent runtime.

An ordinary tool call and a delegation both represent one operation with an eventual outcome. An Agent records a submitted call as pending and fills the outcome in place. A delegation also has a separate lifetime in the pool: other consumers can inspect or wait on it independently of the submitting request. The process view projects responses, delivered steering and completed maintenance from the private timeline. Live output and maintenance without a committed record are transient overlays. A submitted call runs until its outcome arrives; if the task ends without that outcome its effects are unknown. Finalized Agent model blocks keep their existing immutable representation.

Persistent result storage follows the Delegation record and its retained content. The pool does not require a separate result database or an indefinitely retained in-memory timeline. Runtime state can be released once the final output is saved.

One resource-bound managed task supervises the queue and its active executions without claiming timeline busy. All outcomes, including cancellation before admission, complete their Delegation record through one finalization path. A task cancelled while queued never executes. Shutdown signals that supervisor, finalizes queued work as cancelled, cancels active work, and waits for finalization. Disposal warnings report unfinished work independently of busy. A result-storage failure remains visible as a runtime failure until teardown rather than being reported as saved.

## Identity and audit

A short ID such as `sub-1` is a target within one pool. A globally unique run ID identifies the execution for diagnostics. The Delegation record retains both identities and any display name supplied at submission. Names are stored verbatim, may repeat, and do not participate in lookup or execution. An omitted name is absent from task summaries and views; the task ID remains available separately.

Executed runs append process records to a diagnostic JSONL file in the system temporary directory. Pool inspection describes the file layout. Writes queue in order, with each line written before its attachment copies. Normal close awaits the queue; abrupt interruption may leave an incomplete audit, and system cleanup may remove it at any time. A task cancelled before admission has no audit. Audit files are outside recovery points. Normal result retrieval reads the Delegation record, independent of audit availability.

Audit entries preserve the original input, queued and delivered steering, observed link changes, request instructions, maintenance results (removal reasons or checkpoints with completion data, or failed attempts with error details), finalized model blocks, diagnostics, and completion measurements. Attachments from delivered tool outcomes are queued for copying beside the audit while the temporary content scope is open. Rejected or invented references remain part of the recorded tool input without acquiring content ownership. A write failure logs a warning without changing the task outcome. Missing audit files alone are normal.

## Observation

Resource listings expose task IDs, concise descriptions, states, and measurements. Task details share the full input, background, submitter, and status across phases. Queued tasks offer steering and cancellation. Running tasks show usage and the live process: the activity log followed by steering still waiting in the input queue. Finished tasks show their outcome, usage, report, and the instructions they received or missed, with no process log. Live observation uses an object channel that sends the current task snapshot and queued steering whenever the task changes. The final update is delivered before runtime buffers are released. If the observation channel closes, keep the last task snapshot and show the connection problem separately. Reconnecting resumes observation without changing the task state.

Each task keeps a compact activity log of thinking, text, tool, pruning and compaction steps in response order, with delivered steering at its position. During maintenance the live status reports `pruning` or `compacting` before returning to ordinary request states. Tool steps retain their implementation identity so views can show localized tool names. Text steps carry a one-line preview rather than the full text. The log is derived from the live process while the task runs and is saved with its result. Wait views and running task details render the same one-line steps.

Check returns an instant snapshot of one task in any state without waiting. Its model output includes the run ID for diagnostics. Both the model output and the view show current activity and usage while running, or the report, outcome, usage, and undelivered instructions after completion. The running summary describes the current activity and the matching tool's subject, without a step history. Its view remains a frozen snapshot.

Wait returns task identities and states to the model, including terminal outcomes. Activity and reports are absent from its model output. While waiting, its view displays recent activity and usage for running tasks. Finished tasks show only their identifying status row, and the settled wait retains those rows without activity or reports. The pool task details show the final report after completion.

Changing history can hide a selected delegation without stopping its execution. When it becomes visible again, the observation stream supplies a fresh process snapshot. Closing the view releases its subscription. The temporary audit may contain additional process details; the retained result is the Delegation report.
