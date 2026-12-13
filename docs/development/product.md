# Product purpose and boundaries

Asterism is a personal desktop agent workbench. People organize a piece of work, supply material, observe execution, and continue from its results or history.

The product name is Asterism, with `asterism` used in code. The name describes a recognizable arrangement of stars: objects and relationships become meaningful through how a person organizes them.

## Organize work around objects

A session contains a piece of ongoing work. Agents, materials, and capabilities appear as cards and links. Tool details expand when useful, rather than turning every message and call into a permanent canvas object.

The workbench supports research, file maintenance, programming, and other personal tasks. A single agent must offer a complete experience; agent count is not a product success metric.

Software-use and plugin-development guidance is maintained as English Markdown inside the project. Models read relevant topics on demand and explain them in conversation. A separate public documentation site and localized manual editions are outside this model.

## Design a working environment, not a model-specific harness

Asterism aims to be a durable working environment rather than a harness organized around compensating for current model weaknesses. Two product tradeoffs follow from that direction.

First, avoid building rigid interaction modes, mandatory staging gates, or host-authored behavioral restrictions meant to restrain models or prescribe how they work. Guardrails invented for yesterday's model mistakes become permanent friction for users and stronger models alike. The environment states what objects exist, what operations do, and what happened; working cadence, review points, and task habits belong to user instructions, roles, skills, and explicit resource links.

Second, keep the workbench's tool model, discovery contracts, and context management uniform across models instead of branching runtime behavior by model identity, probing for model quirks, or maintaining parallel degraded execution paths. Real transport and wire-protocol differences belong in explicit, user-controlled connection compatibility settings rather than hidden heuristics. This accepts an intentional tradeoff: when a model cannot work reliably with the environment's standard primitives, the expected remedy is choosing a more capable model rather than fracturing the runtime into per-model variants.

## Preserve history without claiming recovery

Asterism owns the history of work independently of any provider or agent framework. Browsing history leaves current reality unchanged. Continuing from another position changes the active path and reconstructs recorded object relationships.

Resource state restoration is a separate capability. External directories do not promise filesystem rollback or isolated branches. Timeline-backed resources such as Notes and Project Boards restore their projected state along the session cursor, whereas non-timeline state remains independent of cursor movement.

Directory resources validate interaction with external mutable data. Resources that explicitly record their state can validate reconstruction and restoration. Current resource examples do not define a final catalog.

## Keep the product boundary explicit

The application starts as single-user local software. Links define what each agent sees, and the runtime accepts operations only on visible objects so the environment matches the model's view. This boundary focuses context; it is not a permission system or an operating system security boundary.

Multiplayer collaboration, a plugin marketplace service, cloud synchronization, a general shell sandbox, and automatic rollback of arbitrary system effects are outside the initial product scope.

## Judge the experience

A useful workbench makes these facts understandable:

- Which work is running, waiting for input, complete, or interrupted.
- Which objects an agent can use and which operation affected an object.
- How views relate to persistent objects and background execution.
- How to continue from history while inspecting current external state.
- How earlier operations remain inspectable after links or plugins change.

Using the software should not require continuous manual canvas arrangement.
