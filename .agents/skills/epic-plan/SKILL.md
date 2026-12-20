---
name: epic-plan
description: Frame a product idea, resume or reshape an Asterism epic, and organize related work in plans/. Use for product planning and handoff, including early ideas without an implementation plan.
---

# Plan an epic

Start with the repository's `AGENTS.md` and [planning conventions](../../../docs/development/planning.md). The result should let another maintainer continue from the repository alone.

1. **Find the need.** Identify who is trying to do what, what gets in their way and why the change matters. Ask about unresolved choices that would change the goal. An idea can be worth saving before anyone investigates the code.
2. **Find the right home.** Search active plans for the same goal and look for relevant prior work by topic, including archived records. Reuse an existing epic where appropriate. If a single task already conveys everything worth keeping, suggest using that task alone.
3. **Frame the goal.** Use the product capability as the name. Describe the intended experience in the user's terms and preserve useful context for a future release writer. Keep the goal independent of a proposed implementation, version number or marketing title.
4. **Build a short index.** Link useful plans under `Related plans` using the repository's archive convention. Explain a connection briefly if the title alone is unclear. Keep a small bug or loose end inline. Leave the index empty if there is nothing to link yet.
5. **Choose the next useful step.** Identify any work that deserves its own investigation or task. Settle scope with the user before filing deferred work. Stop at the idea if that is all the user wants to capture.

For a revision, update the current description and relevant links rather than appending a change log. Preserve unresolved concerns unless the decision settles them. Point the maintainer to the epic and the next question or action. Use `epic-review` when the question is whether the product already meets the need.
