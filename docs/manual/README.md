# Asterism manual

The application manual helps an Agent answer questions about using Asterism. Its topics explain what to choose, how resources work together and why a user might see a particular result. The Manual resource also includes separate guides for plugin authors.

Each topic stands on its own. The manual describes behavior, not the user's current setup. The explanation for a missing reply, for example, depends on the actual connections, link directions and recorded actions in that session.

## Questions about Agents

| User's question | Topic |
| --- | --- |
| Should I use an Agent, a Reactor or a Subagent Pool? | [Choose how to work with Agents](using/working-with-agents.md) |
| Why did a message join the current work or start a new run? Can I stop or resume it? | [Agent conversations and Reactor runs](using/resources/agents.md) |
| Who can send a message, see a report or reply? Should I use Mesh or Room? | [Communication between Agents and Reactors](using/resources/agent-communication.md) |
| How do I delegate a task, guide it or get its report? | [Subagent Pools](using/resources/subagent-pools.md) |
| Can I reuse a role with a different model or set of resources? | [Models and Agent roles](using/models-and-agents.md) |
| How can a Router and Workers coordinate? | [Agent paradigms](paradigms.md) and [user-defined workflows](using/workflows.md) |

## Find a topic

| Area | Purpose |
| --- | --- |
| Root topics | Workbench concepts and Agent paradigms |
| `using/` | Getting started, session lifecycle, configuration, workflows, and diagnosis |
| `using/resources/` | Related resource types grouped by their role in the work, with relationships, behavior, and caveats |
| SDK guides | Plugin boundaries, tool calls, saved data, and presentation |
| Built-in public API guides | Integration with an existing Agent and model-facing resource creation |
| Plugin examples | Source prototypes to read for SDK-only plugins and built-in Agent integrations |
| Artifact guide | Delivery and runtime dependency choices |

Resource topics explain what helps users choose an arrangement or understand an observed result. The available creation entries and inspected tool contracts supply operational details rather than requiring the manual as an invocation reference.

For plugin implementation, follow the target release's public SDK or domain exports to their declarations, then inspect the corresponding application source and tests. The manual pairs design guidance with readable prototypes, not an API inventory.
