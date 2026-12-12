# Familiar harness experiences through importable Agent roles

Filed: 2026-12-12. Status: deferred research. The bilingual website showcase and one working sample exist. No vendor-inspired role has been validated.

**Resume here:** Start with a read-only comparison of Codex and Asterism. The first deliverable is a sourced map of the prompt, tools and environment, with a decision on whether a role alone can deliver the intended experience. A list of missing primitives is a useful outcome. Writing a Codex prompt is premature until that comparison is complete.

## Product intent

Many coding harnesses deliver a coherent development routine by choosing tools, instructions and execution behavior together. Asterism takes an approach closer to a graphical Pi: give people independent building blocks and let them shape a workbench that suits them. Having `update_steps` available does not require an Agent to plan every task. A Subagent Pool is a separate resource; an Agent need never see one.

An Agent role can describe how to work throughout a conversation, not just which job to take. Its instructions accompany requests from initial exploration through progress reporting, user decisions, verification and handoff. Skills supply reusable methods when loaded. Resources and links provide the actual working environment. Plugins can add capabilities or change execution behavior that instructions alone cannot enforce.

For newcomers, customization should not be the price of entry. Someone used to Codex should be able to choose a familiar routine for their GPT model, start working, and edit it later. The same downloadable role also teaches experienced users how primitives fit together. The target is a familiar working style, not identical model behavior or compatibility with a vendor runtime.

## What exists

- [Website sections](../website/src/components/Workflows.astro) follow the collaboration examples. The first explains the product philosophy; the second pairs onboarding copy with a role calling card. Keep the card editorial, with download as its only action. No settings replica, prompt editor or placeholder vendor claims. [English and Chinese copy](../website/src/i18n/content.ts) lives under `workflows`.
- [Pathfinder](../website/public/roles/pathfinder.json) is an importable sample for planning and verification, not a researched harness preset. Both locale links returned the file. The site built, desktop and narrow layouts were inspected in Chromium, and the built JSON passed the application's in-memory import path without changing built-ins. Desktop import and actual model behavior remain unverified.
- [Role transfer](../packages/builtin/src/configuration/agent-transfer.ts) carries role settings, not provider credentials, model definitions, installed skills, plugins or resource links. See [role instructions and request preparation](../packages/builtin/src/agent/preparation.ts), [built-in defaults](../packages/builtin/src/configuration/defaults.ts) and [user-facing import semantics](../docs/manual/using/models-and-agents.md).

## Research and delivery

1. **Study Codex first.** Record dated, versioned public sources and observable behavior for the target model and environment. Distinguish base instructions, conditional prompt fragments, tool descriptions, project context, model behavior and runtime guarantees. Note what is unknown. Keep evidence in a dated `ref-` record when the research is done.
2. **Adapt to local capabilities.** For each behavior, record its purpose, triggering conditions, original tool inputs and feedback, Asterism equivalent, availability in a stock installation, and remaining mismatch. Investigate planning, file discovery and editing, command execution, parallel work, delegation, user decisions, progress and verification. Check the tools the model actually discovers, including link requirements and optional plugins. Localization means rewriting instructions around those contracts, not translating prose or substituting tool names.
3. **Decide feasibility with the user.** Separate what role instructions can reproduce today from missing reusable primitives and behavior requiring a plugin or runtime support. Prioritize gaps by their effect on real tasks. Discuss changes to shared capabilities separately; keep vendor-specific workflows out of the default harness. If essential behavior is missing, defer the preset and record the blockers.
4. **Validate a candidate before offering it.** Use a distinct, editable, user-selectable role with `availableToAgents: false`. That limits selection by other Agents, not its own delegation targets. Start without additional resource restrictions unless research shows a need. Keep `general` built in, unchanged and off the download list. Users choose the imported role in its place. Test the website download and desktop import in an isolated configuration, then compare representative tasks with the same model and linked resources under `general` and the candidate. Check both a simple question and multi-step work with a decision or failed check.
5. **Repeat for Antigravity.** Investigate task tracking and interactive outputs. Steps and Widget are possible counterparts, not established equivalents. Decide how to present multiple real cards and whether to retain Pathfinder once there is a validated selection.

The long-term test is whether an ordinary configured installation, with the model and project resources needed for the task, needs only a role import and selection to adopt the routine. Record any extra setup explicitly. Do not count a required companion plugin, private skill, special wiring or runtime change as a role-only success.

Related work: [coding capability gaps](todo-2026-12-08-daily-and-coding-agent-gaps.md), [execution modes](todo-2026-12-09-orchestrator-mode-extensibility.md) and [website recipes](todo-2026-12-02-website-recipes.md). These cover tools, runtime mechanisms and multi-resource arrangements respectively; they are not prerequisites by default.
