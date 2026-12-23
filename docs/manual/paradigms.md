# Agent paradigms

Asterism is a desktop, resource-centered workbench. Resources, links, tools, history, and views form a shared foundation for different ways of working with Agents. Resource-centered design belongs to the whole workbench, not to one particular Agent paradigm.

## Paradigms, plugins, and workflows

A **paradigm** describes a general model of interaction and organization: how users engage with Agents, how participants divide responsibility, and how they coordinate. Ordinary one-to-one assistance, Router–Worker coordination, and peer collaboration are different organizational models.

A **plugin** supplies executable capabilities and interfaces. Paradigms and plugins are not one-to-one: one plugin's resources can support several paradigms, and capabilities from several plugins can participate in one paradigm. Adopting another paradigm does not inherently require another plugin or a different execution loop.

A **workflow** is the user's concrete arrangement for accomplishing work. It specifies responsibilities, methods, handoffs, and completion criteria through assistant roles, skills, task instructions, and a workbench arrangement with explicit resource links. A workflow can apply or combine organizational models using the available capabilities.

For example, Router–Worker describes a coordination model. A user defines its workflow by assigning the Router and Workers their responsibilities, choosing their communication routes, and specifying how this task is assigned, reported, and accepted. Assigning a supervisor to follow through with another Agent is likewise a user-defined workflow, not a requirement to install another execution system.

The harness is the model-facing description of the execution environment, including infrastructure prompts, tool descriptions, and operation feedback. It describes primitives and their contracts. Users define workflows; the harness does not supply prescribed task sequences.

## The shared resource foundation

The shared foundation lets participants use explicit resources without requiring every implementation to adopt the same internal model. A plugin owns the behavior it adds; sharing the workbench does not erase that responsibility boundary.

The builtin plugin provides conversational Agents that can also participate as resources. Their independence and ability to communicate support more than the main one-to-one interaction model.

A session can contain several Agents alongside directories, notes, terminals, and other resources. Each built-in Agent has its own conversation derived from the session's current history. Sharing a session does not imply sharing model context or links.

Directed links determine available resources and communication routes. Card placement supports navigation and observation. Spatial proximity, names, and reporting relationships do not change what a participant sees. Links shape context; they are not a permission system or an operating-system sandbox.

## The main paradigm: one-to-one assistance

The main paradigm is the familiar interaction between a user and an Agent: the user asks a question or gives a task, the Agent responds or acts using available tools, and the user provides clarification, feedback, or the next request.

There is no special coordination architecture implied by this interaction. Several such conversations can coexist on the workbench, with each Agent working from its own inputs and linked resources. The builtin plugin supplies this ordinary conversational experience together with capabilities that users can combine into other organizational models.

An Agent can respond to the user while also receiving reports or resource events. Receiving information from other sources enables coordination without requiring a separate kind of Agent; its responsibilities determine what it should do with that information.

## Other organizational models using built-in capabilities

The following models can be arranged with builtin resources, assistant roles, and user instructions. They are compositions, not separate installed modes or harness-provided workflows.

### Router–Worker coordination

Router and Worker are roles. For a continuing user-facing conversation, give an Agent the Router role to distribute tasks, collect reports and return questions or results. For independent intake, a [Reactor](using/resources/agents-and-mesh.md#reactor-one-independent-run-per-input) can play the Router role instead. Each report then starts a fresh run, so the Router needs a way to find the assignment, such as a shared task reference. Workers handle their assigned work in separate conversations.

Choose communication routes that support both assignment and reporting. Each Worker needs its own resource access; the Router’s resources are not automatically inherited. A bounded investigation and an ongoing conversation have different continuity needs, even when both are called Worker tasks.

The user defines dispatch responsibilities, reporting conventions, escalation, and completion criteria through roles, skills, and task instructions. Assigning these roles establishes an organizational agreement, not additional execution guarantees such as automatic recovery.

### Peer collaboration

Agents communicate directly without a permanent central dispatcher. Participants can specialize by subject or contribute different perspectives to a shared problem. Direct links or Mesh provide communication; shared resources provide material.

The user defines responsibilities, how findings are exchanged, and how open decisions are resolved. The collaboration model does not require a new Agent implementation or a built-in hierarchy.

### Blackboard-style collaboration

Participants coordinate around shared material such as a note or a set of files containing evidence, hypotheses, partial results, and unresolved questions. Agents consult and update that material according to the user's chosen conventions.

Built-in notes, directories, and communication resources can support this organization. Sharing a note does not itself notify participants or schedule their work; communication or an event-capable integration supplies the chosen activation mechanism. A plugin could add structured contributions, automatic activation, or specialized views where those capabilities are useful.

## Models that may benefit from additional plugin capabilities

Plugins extend the available primitives when a desired arrangement needs capabilities not supplied by its current resources. The following are possible extension directions, not additional bundled execution systems. Their implementation can reuse builtin capabilities rather than replacing the whole Agent experience.

### Dataflow and state-machine execution

Work becomes eligible according to explicit dependencies or state transitions. A node or state can invoke a model, perform an operation, collect user input, or wait for a result. A plugin could provide dependency evaluation, transition state, and a graph or state-oriented interface.

The user supplies the task graph, branching conditions, and acceptance rules. Conversational Agents can also track structured task dependencies and handoffs with builtin's Project Board; runtime-enforced automatic graph execution is an additional capability. Workbench resource links establish visibility, not execution dependencies.

### Actor-style systems

Participants own local state and handle messages through mailboxes. A plugin could provide specialized state, message handling, persistence, and inspection when an application needs semantics beyond ordinary Agent conversations.

Builtin already supports independent Agents and message exchange. An actor-oriented extension can add the particular state and execution behavior needed by its use case, rather than treating every message-based arrangement as a separate plugin.

### External-runtime and terminal-centered systems

An external Agent runtime or interactive terminal can serve as the primary execution surface. A plugin could integrate its inputs, progress, cancellation, results, and saved state with the workbench while that runtime owns its internal execution loop.

A terminal running an Agent program is not automatically a structured integration. An integration defines which operations and observations it exposes. This direction lets users retain an existing execution environment and combine it with other resources and participants.

## Combining organizational models and implementations

A user can combine one-to-one assistance, routing, peer discussion, and shared-material collaboration with built-in resources. For example, a user-facing Router can assign work to a group of peers and discuss their combined result with the user. The user defines the workflow that connects these arrangements.

When a composition crosses implementation boundaries, agree on what participants exchange and what the exchange means. Sharing the host does not automatically make independently implemented systems interoperable. An integration can expose useful work and results without requiring every participant to adopt its internal representation.

Multi-paradigm support therefore comes both from composing existing capabilities and from extending them. A plugin boundary is an implementation boundary, not a boundary around every possible way of organizing Agents.
