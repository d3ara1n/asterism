# Design how users discover relevant workbench actions

Filed: 2026-12-25 · Design exploration only. No implementation is approved.

After an Agent finishes a turn, help the user discover a useful next action without asking the working Agent to advertise features. Someone who has just assembled several resources and participants might want to save the arrangement as a template. Someone who considers the assignment finished might want to review the work and extract lessons. Finishing a turn alone does not establish that the assignment is over.

## Starting point

Prediction anticipates what the user might type. A suggestion would identify a useful action, not another way to phrase a follow-up message. Today a completed turn [makes prediction available](../packages/builtin/src/agent/prediction.ts); the [Composer](../packages/builtin/src/agent/conversation/Composer.tsx) requests it when eligible.

One candidate is to use the same [independent model request](../packages/builtin/src/agent/agent.ts) for both results. A prediction could remain inline while a few optional action cards appear above the Composer. The model might offer either, both or neither. A card inviting the user to reflect on completed work would be an entry point, not the review itself.

Independent reflection is a way to think about related features, not a commitment to a shared scheduler or API. A suggestion for the user has a different audience from a [temporary contribution to model input](todo-2026-12-25-resource-reminders.md).

## Questions for design

- When would a suggestion help rather than interrupt? Compare the end of a turn with the moment the user returns to an empty Composer. What if the user is already typing or the turn finished in the background?
- What evidence would let the model distinguish a reusable arrangement from a one-off task? Which actions are worth offering, and who determines whether they are available?
- Is sharing the prediction request worth the effect on latency, output format and settings? Should suggestions be available when input prediction is off?
- Where should actions appear, how long should they remain relevant, and what should selecting one do? Consider an arrangement that changes before the user acts.

The next decision is whether a concrete interaction such as saving a template warrants this feature, and which tradeoffs the user accepts.
