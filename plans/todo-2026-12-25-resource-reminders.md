# Design temporary context from linked resources

Filed: 2026-12-25 · Design exploration only. No implementation is approved.

A personal Agent with an explicitly linked Memory resource should be able to use a relevant preference for the current task without turning it into a permanent instruction or another conversation message. An unrelated coding Agent should receive no personal memory. The first design case is memory retrieval, not how memories are learned, reviewed or stored.

## Existing behavior and candidate design

The builtin [resource context contract](../packages/builtin-api/src/resource-context.ts) contributes context files to the [system prompt](../packages/builtin/src/agent/preparation.ts). A resource event records something that happened and can start work. Neither describes a preference relevant only to the question at hand.

“Reminder” is a working name for a possible temporary contribution near the end of model input. It could be replaced or omitted on subsequent requests without waking an Agent or inserting a message into conversation history. Whether this needs a new contract is open. Compare the existing [projection contract](../packages/builtin-api/src/context-projection.ts) and [request assembly](../packages/builtin/src/agent/agent.ts) against the memory use case. How knowledge reaches the model is separate from how it is learned or [suggested to the user](todo-2026-12-25-composer-suggestions.md).

## Questions for design

Consider a scheduling question that takes several tool calls, a correction from the user, and an unrelated code review in the next turn. What should the model receive at each step? Compare that sequence with unlinking Memory midway through the work and with a second Agent that never had the link.

- What information would let a linked resource select relevant material? Does it need the current input, more conversation context or neither?
- When should retrieval happen, and how long should its result be used? Distinguish a model request, a turn and a new user input. Each request still respects its captured resource links.
- Where could a contribution appear relative to tool calls and results? What would that mean for attribution, ordering, context budgets and prompt caching?
- Which requests, if any, need the material besides ordinary work? How should prediction, pruning and compaction treat temporary information?
- What should remain visible in diagnostics without retaining temporary text? How does this differ from the model later mentioning a preference in its own answer?

The design outcome should explain whether a distinct mechanism is needed and identify the behavioral choices requiring agreement before API or implementation work.
