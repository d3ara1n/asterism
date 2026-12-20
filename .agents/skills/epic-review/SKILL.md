---
name: epic-review
description: Assess an Asterism epic against the actual product, identify missed needs and remaining blockers, and recommend whether to keep working, change direction, or consider a release.
---

# Review an epic

Read the repository's `AGENTS.md`, [planning conventions](../../../docs/development/planning.md) and the epic itself. This is a product judgment. The separate `pre-release-review` skill covers engineering review of a release candidate.

## Reconstruct the goal

State the need in plain language. Read the latest conclusion and any inline loose ends. Establish which version matters: work in progress, a particular candidate, or what users can access today. If they differ, keep the distinction visible.

## Check the experience

- Start with the shortest route to an answer. A linked task and its recent commit may suffice. Follow archived outcomes, documentation, code, user observations or history where they clarify the experience. Stop when further reading would not change the recommendation.
- Walk through the intended use from the user's perspective. Look for a missing step no task covered, a feature that is still hidden, or a compromise that changes the result. Consider whether the alternative solves the original problem.
- Revisit known problems. Explain which ones prevent the intended use and which could wait. A checked link means archived; an unchecked one can still be unrelated to readiness.
- Where evidence runs out, name the uncertainty and the smallest observation or product decision that would settle it. Distinguish inferred behavior from observed behavior.

## Leave a useful conclusion

Lead with the recommendation and why. Say what someone can do now, what still matters, and what should happen next. Point to the few facts that support the judgment. A simple case deserves a short answer.

When plan updates are in scope, leave that assessment in the epic in natural prose, replacing stale conclusions. Keep small follow-ups there. For a read-only review, return the proposed conclusion instead. Surface changes to the goal, work to defer, and decisions to retire an epic for the maintainer. A recommendation to release does not start a release.
