# Choose how to work with Agents

The first question is what should happen **when the next message arrives**. A continuing conversation, a fresh response to each event, and a delegated assignment solve different problems. The same Researcher role can be useful in all three.

| What the user needs | Choose | What carries over |
| --- | --- | --- |
| “Keep investigating this with me. I’ll send corrections as we go.” | [Agent](resources/agents.md#agent-continue-a-conversation) | One conversation, including earlier work as it fits or is summarized. |
| “Handle each incoming question independently, even while another is being investigated.” | [Reactor](resources/agents.md#reactor-one-independent-run-per-input) | The role, model settings and resource links. Each message delivery starts a separate run. |
| “Have someone check these sources and bring back a report.” | [Subagent Pool](resources/subagent-pools.md) | The pool's shared resources and saved task results. Each assignment starts with its own brief. |

## Can an ordinary Agent handle events?

Yes. An **Agent** can receive messages and resource events in the same conversation where the user works. Choose it when a correction, a decision tomorrow or several reports should build on the same discussion. For example, a Researcher comparing suppliers can use a later message about budget to revise its shortlist. Use a separate Agent for a second long-lived discussion.

## When should a message start fresh?

Choose a **Reactor** when unrelated inputs should not steer each other. For example, a Researcher answering questions through [Chat](resources/messaging.md) can investigate two unrelated requests independently. It needs both incoming delivery and a way to send the answers. The text in a completed run is a local account; it does not go back to Chat automatically.

The tradeoff is follow-up. “Use the cheaper one” starts another run, even with concurrency set to one. A quoted message, a task reference or a shared Note can identify the earlier choice. If the user expects a conversation without having to supply that connection, prefer an Agent.

## When is a subagent enough?

Choose a **Subagent Pool** when a coordinator can describe a specific assignment and judge its result. An Agent writing a report can delegate a source check to a Researcher through the pool. The task needs the claim to check and access to the evidence through the pool. The coordinator can guide the task while it runs and read the report afterward. A finished task is not a new contact for follow-up messages.

## Can these work together?

Yes. A Reactor can receive a question, delegate several checks through a linked pool, wait for their reports and send one answer during the same run. A later message to the Reactor is a separate run. If the coordinator instead needs a continuing discussion with a particular specialist, [connect a worker Agent](resources/agent-communication.md#direct-messages-and-replies).

A [role](models-and-agents.md#shape-working-habits-with-an-agent-role) defines responsibilities. [Links](resources-and-tools.md) determine which resources each participant can use. Neither a role name nor a separate working context isolates shared files. Two researchers with access to the same Directory can change the same files.
