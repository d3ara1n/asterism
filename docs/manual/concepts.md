# Core concepts

Asterism is a local workbench for working with agents. A session keeps the work together; resources supply material and capabilities; cards show the objects involved.

## Paradigms and workflows

An **Agent paradigm** describes a general model of interaction and organization. The main paradigm is ordinary one-to-one assistance between a user and an Agent. Resources form the shared foundation across paradigms. Plugins supply capabilities: builtin can support both one-to-one assistance and Router–Worker coordination through roles and communication resources. Paradigms and plugins are not one-to-one.

A **workflow** is how you choose to get a task done. Even with one Agent, you can decide when to discuss a plan, which decisions to reserve for yourself, and what evidence you need to accept the result. With several Agents, you also decide how to divide responsibilities and hand off results.

Asterism provides **primitives**, building blocks you can use independently. For example, an Agent can show a list of steps without having to plan every task. A Subagent Pool can be on the canvas without being visible to that Agent. The harness tells the model what is available and how it works. You shape the workflow through Agent roles, skills, task instructions, and the resources you link.

## Sessions and agents

A **session** contains the inputs, objects, relationships, and history for a piece of work. It can exist independently of an Agent conversation. In builtin, several Agents can share a session, each with its own conversation derived from that session’s current history.

An **Agent role** describes reusable responsibilities and working habits. It does not decide whether work continues in the same discussion. An **Agent** keeps a conversation, a **Reactor** handles each incoming message or event in a fresh run, and a **Subagent Pool** takes assignments for individual subagents. Reusing a role does not share the work or its resources. See [Choose how to work with Agents](using/working-with-agents.md) for examples.

A message can be a user request, another Agent’s report, or an event from a resource. Its source matters when deciding how to interpret it: a report or event supplies information, not the user’s approval for a new scope of work.

## Resources, links, and tools

A **resource** is an object with an identity and a type. A directory, note, terminal, or another agent can be a resource. A path or URL in a message is information; the corresponding capability comes from a resource.

A **link** makes a resource visible to a receiver, such as an agent, and a visible resource is usable. The relationship is directed: the opposite direction requires its own link. Sharing a session or working toward the same goal does not make participants visible to each other.

A **tool** performs an operation. Available resource tools depend on the resource type, its link to the agent, and the execution environment. A card on the canvas is a view for the user; it does not put its object in an agent's context.

Links decide the objects supplied to a model, and resource operations accept exactly those objects, so the environment matches what the model was shown. Use them to keep each agent's context on its task. Links are not a permission system or an operating system sandbox: shells, terminals, plugins, and MCP servers run with the current operating system user’s capabilities.

Each model request captures its configuration and links for that response and its tool calls. Changes made during a response take effect in the next request.

## Cards and object lifetime

A **card** is a view of an object. Moving, folding, or hiding a card changes presentation. Removing the object changes the session and ends its resource lifetime when applicable.

Opening another session does not stop background work. Archiving a session or exiting the application ends its running resource instances.

## History and current state

A session records history as a tree. Its **current timeline** is the path used for continuing work. Browsing history selects a candidate; explicitly continuing from a position changes the current timeline.

Continuing from an earlier position and adding new work creates a **branch**, preserving the earlier continuation. This changes which history and objects are active. Notes reconstruct their contents from the selected timeline. External files in a Directory keep their current contents. What can be restored depends on the resource.
