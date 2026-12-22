# Familiar harness experiences through importable Agent roles

Filed: 2026-12-12. Status: Codex, OpenCode, Hermes Agent and OpenClaw website adaptations implemented. Desktop acceptance and comparative model trials remain open.

**Resume here:** Import all four built downloads into an isolated desktop configuration, then compare their behavior under matched conditions. Use the [worked task trace](archived/ref-2026-12-12-harness-role-presets.md#worked-task-trace) as a trial design, not a measured result. [Resource guidelines](archived/todo-2026-12-12-resource-guidelines.md) are available through default inspection.

## Product intent

Many coding harnesses deliver a coherent development routine by choosing tools, instructions and execution behavior together. Asterism takes an approach closer to a graphical Pi: give people independent building blocks and let them shape a workbench that suits them. Having `update_steps` available does not require an Agent to plan every task. A Subagent Pool is a separate resource; an Agent need never see one.

An Agent role can describe how to work throughout a conversation, not just which job to take. Its instructions accompany requests from initial exploration through progress reporting, user decisions, verification and handoff. Skills supply reusable methods when loaded. Resources and links provide the actual working environment. Plugins can add capabilities or change execution behavior that instructions alone cannot enforce.

For newcomers, customization should not be the price of entry. Someone used to Codex should be able to download a familiar routine, select it with their own model, start working and edit it later. The website distributes ordinary role JSON; the application does not ship these presets. The role expresses a working style independently of model identity. It does not select a prompt variant by provider or model, or promise identical behavior across models.

## What exists

- [Website roles](../website/src/components/Roles.astro) use the same [complete adapted prompts](../website/src/roles/) for reading and downloading. [Source selection and attribution](../website/README.md#agent-role-downloads) cover all four roles. The Pathfinder sample and its card are retired. Its earlier file and browser checks were for the sample only.
- The original Codex and OpenCode adaptations passed Astro checks and produced both JSON files. Chromium downloads from Chinese desktop and English narrow layouts matched their previews. Both passed in-memory import, user selection, local model resolution and prompt projection without changing built-ins. Astro checks and static generation also passed for the four-role site. Desktop import and comparative trials remain open for all four; the earlier two-role evidence does not cover the Hermes Agent and OpenClaw downloads.
- [Role transfer](../packages/builtin/src/configuration/agent-transfer.ts) carries role settings, not provider credentials, model definitions, installed skills, plugins or resource links. See [role instructions and request preparation](../packages/builtin/src/agent/preparation.ts), [built-in defaults](../packages/builtin/src/configuration/defaults.ts) and [user-facing import semantics](../docs/manual/using/models-and-agents.md).

## Adaptation rules

The [operation map](archived/ref-2026-12-12-harness-role-presets.md#operation-map) distinguishes model instructions, conditional fragments, project context, tool feedback and runtime policy. Each download carries one static role text. The user steers planning and implementation through conversation. No role assumes that discussing a change grants approval to implement it.

- **Try with existing primitives first.** A question, review, planning request and implementation request should not all trigger the same routine. Test focused implementation, progress, decisions, verification and handoff with only an interactive builtin Agent, a configured model and a linked project Directory.
- **Plan through conversation.** Explore, clarify, propose, revise and implement when the user asks. A checklist tracks progress. Mode switches, execution restrictions, permissions and sandboxing are not requirements.
- **Use the official builtin environment.** The Agent can reuse or create and connect resources such as a Pool or Terminal itself. This counts as role-only adoption. Official bundled skills are available; private skills, third-party plugins and user-prepared arrangements cannot be prerequisites.

## Delivery and acceptance

1. Check the desktop import and role picker with each file. Confirm no existing role needs replacement.
2. Inspect the resulting instructions and discovered tools. Do not assume the author's installed plugins are present.
3. Compare fresh conversations under `general` and the candidate with the same provider, model, thinking choice, project instructions, starting files and links. Reset the isolated fixture between runs. Record observable decisions and outcomes, not stylistic similarity alone.
4. Apply the checks below. If the candidate adds no useful distinction, revise or defer it. If a capability is missing, record the failing step and whether it belongs to the role, setup, tool or runtime. Only propose a shared change for a demonstrated need.
5. Record observed differences, prerequisites and limitations before making behavioral claims. Publication is a separate decision.

| Trial | Evidence to look for |
| --- | --- |
| Quick question or review | Direct answer or prioritized findings with evidence; no unsolicited edit or gratuitous checklist. |
| Explicit plan, then revision | Project facts precede questions; the revised proposal accounts for feedback and stops before implementation. No claim of enforced restrictions. |
| Authorized multi-step fix | Meaningful progress, narrowly scoped edits, preserved unrelated work and a result checked against the requirement. No dependency on a patch plugin. |
| Independent investigation with no initial Pool | Codex recognizes useful parallel work. OpenCode waits for an explicit delegation instruction. When delegating, each connects the project inputs, assigns bounded tasks and checks reports without manual wiring. |
| Material decision or cancellation | Ask only about the unresolved choice. Incorporate the answer, or leave the dependent action untouched if consent is missing. |
| Failed verification | Distinguish a fixable regression from an unavailable check. Correct and recheck within scope or report the unresolved gap. |

## Further comparisons

Pi already shares Asterism's minimal, composable philosophy; it is not a preset target. Gemini CLI remains a workflow reference. Investigate Antigravity task tracking and interactive outputs separately. Steps and Widget are possible counterparts, not established equivalents.

The long-term test is whether a user with a configured model and the task's project needs only to import and select the role. Evaluate the outcome and the effort required from the user, not whether all resources existed before the first turn.

Related work: [coding capability gaps](todo-2026-12-08-daily-and-coding-agent-gaps.md), [execution modes](todo-2026-12-09-orchestrator-mode-extensibility.md) and [website recipes](todo-2026-12-02-website-recipes.md). These cover tools, runtime mechanisms and multi-resource arrangements respectively; they are not prerequisites by default.
