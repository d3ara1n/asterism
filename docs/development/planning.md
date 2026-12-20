# Planning across sessions

Keep enough context in the repository for another maintainer to pick up the work without the original conversation, a particular Agent, or a separate issue tracker. A plan describes the current understanding. Revise it as the work changes; Git keeps the history.

Link to a GitHub issue when a public discussion helps explain the need. Keep the discussion there rather than copying the ticket and its status into a second backlog.

## Choose a plan by the question it answers

Plans live together in `plans/`. Use the filing date in `YYYY-MM-DD` form and a descriptive topic.

| File | Purpose |
| --- | --- |
| `epic-<date>-<topic>.md` | What should people be able to do, why does it matter, and where can we find the relevant work? |
| `todo-<date>-<topic>.md` | What work are we leaving for another session? Keep implementation choices and task-specific verification here. |
| `ref-<date>-<topic>.md` | What did we learn that can inform a decision? |
| `review-<date>-<topic>.md` | What did a review find and how were the findings addressed? |

An epic is useful when a product goal deserves attention beyond any one task, often across several releases. It can describe one feature or several changes that improve the same experience. A self-contained task can stand alone.

## Write for the next person

Give an epic a concrete name. Explain the need, the outcome people want, and enough of the motivation to recognize a good alternative or explain the benefit to users later. The eventual release title can tell a different story once the work is in people's hands.

Include a **Related plans** section as a quick index. Use relative Markdown links with readable labels. An unchecked box points to an active plan; a checked box points to an archived one. An idea can start with an empty index, and one useful link may be enough. A plan can serve several goals or none.

The rest is free-form. Keep small follow-ups, known rough edges and open questions directly in the epic when that makes them easier to find. Give work its own plan when it needs independent attention. A short **Outcome** section can capture what actually shipped, what was dropped or what limitation remains. Write what helps a future reader; there is no required status report.

## Assess the product, not the index

Compare the current experience with the need. Follow the most useful leads in the index, recent changes, the implementation or user feedback. A single recent change may settle the question. If a feature exists only behind a development switch, distinguish what is built from what users can access.

An empty list of open tasks can hide a missed use case. An open task may be a refinement that can wait. A different solution may meet the need better than the original proposal. Make the current judgment easy to find: what works, what still matters, and what to do next. Keep genuine blockers distinct from suggestions. Change the goal when the product decision changes.

An epic can give maintainers a reason to release. It neither reserves a version nor authorizes publication. Concurrent epics can finish in any order or ship together. [Release operations](releasing.md) describes how the project currently publishes software.

## Maintain the records

Move concluded plans to `plans/archived/` under their original names, keeping links and index marks accurate as part of ordinary plan maintenance. Archiving means the record no longer needs active work; a discarded approach can be archived too. Each plan stands on its own. Retiring an epic leaves its related work intact, and archiving a task says nothing by itself about the goal.
