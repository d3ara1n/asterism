# Run unattended agentic workflows

Filed: 2026-12-22

A project owner should be able to send a request through Chat, leave the workbench and come back to a completed software iteration. Today the owner still has to open workspaces, carry context between people and Agents, and notice when work can resume. A maintainer Agent should take on those responsibilities, make the decisions delegated to it and involve the owner only when it needs their judgment or authorization.

The owner keeps one point of contact without paying to replay months of unrelated work on each new input. Each substantial assignment has its own workspace where the owner can inspect the evidence, intervene or pick up the work later.

## What an iteration should feel like

1. A request arrives through Chat or a GitHub issue. The maintainer understands why it matters, checks for existing work and decides whether to act. For new work it prepares an independent session with the relevant resources, source references, constraints and acceptance criteria.
2. The specialist investigates, implements and verifies the change. It can delegate locally. A question returns to the maintainer, who can make a routine decision and send it back without involving the owner.
3. If a product choice is reserved for the owner, the maintainer asks through Chat. Other work continues. A reply hours later reaches the original assignment, even if its session has since gone to sleep. A PR review can bring the same work back for refinement.
4. The owner receives a concise report with the result, verification and outstanding risks. They can trace it to the original request and open the work session without having followed the execution live.

Demonstrate both an iteration with no human intervention and one that pauses only the affected assignment for a decision. Use two unrelated requests and a delayed follow-up to show that the right work resumes without replaying the other assignment or creating a duplicate.

## Related plans

- [ ] [Reactor: one independent Agent turn per input](todo-2026-12-22-reactor.md)
- [ ] [Create independent work sessions through Session Manager](todo-2026-12-22-session-manager-creation.md)
- [ ] [Return reports and resume work across sessions](todo-2026-12-22-cross-session-follow-up.md)
- [ ] [Website recipes](todo-2026-12-02-website-recipes.md) describes a narrower intake arrangement with pre-existing live Workers and identifies the missing GitHub Events source.
- [x] [What's New for every release](archived/epic-2026-12-21-milestone-releases.md) covers local release preparation, content and the maintainer's release procedure.

## Daily release assessment

The maintainer makes two independent decisions each day. Do the changes on main warrant a new preview? Is any published preview suitable for stable promotion? Check the relevant quality and installed-update evidence before triggering an authorized workflow, then follow its actual outcome. Either decision can be no.

Exclude previews that have had less than three days of observation since publication. This is a minimum, not a deadline or a ranking rule. A newer candidate does not disqualify an older one. A fifteen-day-old preview can be a better choice than a four-day-old one. If none is suitable, promote nothing.

The [current release planner](../scripts/release-version.ts) rejects older candidates for the same target because a higher stable version could deliver older code to users of a later preview. Resolve the installed update and data compatibility path separately from candidate selection before enabling that promotion. Preserve the chosen source and its matching packages. This goal does not change the [manual release procedure](../docs/development/releasing.md) or authorize publication.

## First working arrangement

Start with Chat, a Reactor in the maintainer role, a shared Todo List and a Worker Agent. Use an Alarm for scheduled checks while the receiving session is available. Verify that a fresh run can find an existing assignment from shared evidence, and that changing the role can switch between routing and handling work locally. Then replace the pre-arranged Worker with a session created on demand and exercise the return path.

Before relying on unattended operation, specify which decisions and external actions the owner has delegated, how GitHub issues, PRs and CI results reach the workbench, and how to discover outstanding work after missed notifications. An external message is evidence, not authorization. Keep project policy in roles, skills and project rules; keep event sources and actions in their respective resources. The host does not need a software development workflow.
