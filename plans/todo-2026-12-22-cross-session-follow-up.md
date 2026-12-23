# Return reports and resume work across sessions

Filed: 2026-12-22 · [Unattended agentic workflows](epic-2026-12-22-unattended-agentic-workflows.md)

A specialist should be able to report progress or ask for a decision after the assigning [Reactor](todo-2026-12-22-reactor.md) run has ended. A later answer, issue update or PR review should reach the same specialist's conversation even after the session has slept. Neither participant should need the other to hold a model turn open.

## What existing resources establish

- [Mesh](../docs/manual/using/resources/agent-communication.md#mesh-access-and-membership-are-different-directions) connects exposed live participants. Membership ends during sleep, and channel-local numbers are not durable addresses.
- A [Todo List](../docs/manual/using/resources/todo-lists.md) can retain shared work and attribution. Claiming an item does not establish a communication route. Content edits do not notify participants.
- [Session Manager](../docs/manual/using/resources/session-manager.md) can inspect sleeping sessions without waking them. Discovery, [creation](todo-2026-12-22-session-manager-creation.md) and message delivery are distinct operations.

## Design from a round trip

Start with a maintainer handing off an issue. The specialist asks a question, the maintainer consults the owner through Chat and the owner replies the next day. Identify what must persist for a fresh Reactor run to locate the original assignment and deliver that decision. Try source references and shared task state before introducing a new work registry.

Decide where the explicit relationship lives, how each direction is established or removed, and which participant may activate a sleeping destination. Compare existing resource links and Mesh with a dedicated relationship only where the existing mechanisms fall short. A known session or Agent ID alone must not grant access. Keep the sender and source attributable without silently exposing the other session's resources or entire conversation.

Define what delivery reports for an active, busy, sleeping, archived or unavailable recipient. Distinguish accepting input from acting on it and from accepting the deliverable. A read must remain a cold read. Specify what requires an explicit wake or restore, and how unresolved work stays visible when delivery is unavailable.

## Check the experience

Use two assignments with similarly named Workers. Let the first session sleep while the second remains active. Return a delayed Chat decision to the first, verify that its existing context is available and that the second receives nothing. Send a report back as a new Reactor input. Remove the route and check that the caller can tell the follow-up was not delivered. No new assignment should be needed merely because the original Reactor run ended.
