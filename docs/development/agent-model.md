# Builtin Agent execution model

The builtin plugin uses one engine for continuing conversations, event-driven work and delegated tasks. The engine processes inputs through model requests and tool batches. The environment supplying those inputs decides whether the next input belongs to the current work, starts another turn or starts independent work. A role supplies instructions and policy; changing a role does not change those boundaries.

## Resources, execution identities and turn containers

These are three questions about the same work, not a hierarchy of classes. The **resource** supplies access through its links. The **execution identity** tells a tool what kind of participant issued its request. The **container** determines which turns share an execution timeline.

| Execution kind | Resource supplying access | Turn container | What persists in session history |
| --- | --- | --- | --- |
| Agent | Agent | One conversation per resource, with successive turns | Conversation records on the selected path |
| Reactor | Reactor | One independent run per accepted input, with one turn if executed | Each run's grouped input, execution records and ending, when recorded |
| Subagent | Subagent Pool | One task per delegation, with one turn if executed | The delegation and its outcome, not the private execution timeline |

A Reactor can run several turns at once because each belongs to a different run. Those turns do not form a conversation. Conversely, several turns in an Agent conversation share a timeline even if the model or role changes. A subagent is a participant in a task, not another resource linked to the pool.

## Input and turn boundaries

A **turn** groups the work on an initial input or batch and any steering delivered into that work. A **request** produces one model response and its tool batch. Tool use can lead to another request in the same turn. A single-turn container therefore supports multi-step investigation, waiting for tools and automatic context maintenance.

Resource-level delivery and steering address different things:

- A workbench **Agent** accepts user input, Agent messages and resource events. Its controller can deliver inputs into the current turn or start another turn in the conversation. Explicit continuation after a stop or failure can resume the same turn.
- A **Reactor** accepts Agent messages and resource events. Delivery addresses the resource, never an existing run. A reply to a message sent by a run starts new work, even if that run is still active. Serial scheduling prevents overlap without introducing context inheritance.
- A **Subagent Pool** accepts delegations rather than Agent messages or resource events. Steering targets an existing task through the pool. It can add information to that task's turn, not start a second one.

Sender attribution records where an input came from. It does not establish a return link, grant access to the sender's resources or identify a task to resume. The [runtime guide](runtime.md#messages-and-attribution) describes admission and delivery rules.

## Choosing the right identity

A resource reference locates the access owner and attributes resource operations. A role ID selects configuration. Neither distinguishes two concurrent runs with the same role on one Reactor, or two tasks in one pool.

- Use the session and **`timelineId`** to distinguish execution timelines. The Agent uses its resource ID, a Reactor run uses its run ID, and a subagent uses the unique run ID assigned to its task at delegation. A pool-local **`taskId`** addresses that task within its pool.
- Use **`turnId`** to relate requests for one piece of work. A continuing Agent uses its turn-opening input record. A single-turn execution can reuse its run ID because no second turn can start there.
- The SDK's **`caller.executionId`** is an opaque binding. Builtin allocates it for one work request and keeps the captured context available through that response's tool batch, including script calls. A new request gets a new binding even when the turn is unchanged. It is not a persistent lookup key. The separate provider-facing `conversationId` supports [request affinity](plugin-sdk.md); its name does not imply a continuing workbench conversation.

The model receives an `identity` block after the prepared instructions, context and skill catalog. Its body explains the execution kind independently of the configured role, even when the role has no instructions. An Agent or Reactor has a `resource-id`; a subagent has a pool-local `task-id` rather than a resource ID. The general reference rules describe resource-specific locations, including [stored Agent attachments](content.md#image-and-document-costs). Identity is a runtime fact, not a new resource link.

For example, a tool identifying the task that issued a call needs the pool and task ID. A context transform distinguishing that task's messages from a sibling's needs the session and timeline ID. A tool reading the timeline captured for a request needs the active request binding.

## History, execution timeline and model context

**Session history** is a tree of recorded facts. A **session timeline** is one path through it. An **execution timeline** orders the facts used by one conversation, run or task. It can be backed by session records or kept privately in memory.

An Agent uses ungrouped records and retains the session positions needed to interpret request origins. A Reactor selects the source resource and the run's [record group](timeline.md#record-identity-and-provenance). Interleaved requests must select the run before choosing a checkpoint or building the reading window. An ungrouped record is not part of any run. The Subagent Pool persists the delegation separately from the task's private timeline.

**Model context** is the input for a particular request: projected messages and any applicable checkpoint, current instructions and available tools. [Context maintenance](context-maintenance.md) changes what the model sees without rewriting the original exchanges. Saving complete runs makes them inspectable; it does not supply them as input to later runs. Likewise, the workbench reading window does not set the model's retention boundary.

## Tool availability and execution context

An Agent, Reactor and subagent use the same tool registrations. A top-level tool can declare eligible **caller resources**. The host matches the kind supplying access, so a tool for pool-hosted callers names the Subagent Pool. A resource tool instead declares the **target resource** it supports. Link visibility, tool policy, role restrictions and interaction availability have their own effects. For example, a noninteractive Agent request still has an Agent access owner.

A tool that needs the specific participant can resolve the [builtin request context](../../packages/builtin-api/docs/agents.md#read-the-calling-agents-execution-timeline). Its execution kind distinguishes an Agent, Reactor or subagent. Its timeline snapshot covers retained facts captured for that request, not all history owned by the resource. The host need not interpret these builtin identities.

## Completion and lifetime

The engine drives generation, tool execution, context maintenance and [request retries](runtime.md#request-retries). The container supplies scheduling, cancellation, budgets where applicable and the decision to start another turn. A request retry occurs within live execution. It does not restart work from historical records.

A continuing Agent can retain an incomplete turn. A [Reactor run](runtime.md#reactor-runs) can be reviewed after it ends but cannot be continued. A [pool task](subagent-pool.md#lifecycle-and-history) can outlive a caller's wait; its durable result belongs to the delegation. Cancellation in any environment does not reverse completed tool effects.
