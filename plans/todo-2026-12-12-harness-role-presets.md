# Familiar harness experiences through importable Agent roles

Filed: 2026-12-12. Status: source comparison complete; candidate selection and behavioral validation deferred. The bilingual website showcase and one working sample exist. No vendor-inspired role has been validated.

**Resume here:** Draft a Codex-inspired, model-independent JSON download under `website/public/roles/`. Use the [authoring procedure](ref-2026-12-12-harness-role-presets.md#authoring-procedure) and [worked task trace](ref-2026-12-12-harness-role-presets.md#worked-task-trace). Combine conversational planning, proactive delegation and follow-through on implementation in one role. No change to application defaults, role format or runtime is needed to start. [Resource guidelines](todo-2026-12-12-resource-guidelines.md) are independent deferred work.

## Product intent

Many coding harnesses deliver a coherent development routine by choosing tools, instructions and execution behavior together. Asterism takes an approach closer to a graphical Pi: give people independent building blocks and let them shape a workbench that suits them. Having `update_steps` available does not require an Agent to plan every task. A Subagent Pool is a separate resource; an Agent need never see one.

An Agent role can describe how to work throughout a conversation, not just which job to take. Its instructions accompany requests from initial exploration through progress reporting, user decisions, verification and handoff. Skills supply reusable methods when loaded. Resources and links provide the actual working environment. Plugins can add capabilities or change execution behavior that instructions alone cannot enforce.

For newcomers, customization should not be the price of entry. Someone used to Codex should be able to download a familiar routine, select it with their own model, start working and edit it later. The website distributes ordinary role JSON; the application does not ship these presets. The role expresses a working style independently of model identity. It does not select a prompt variant by provider or model, or promise identical behavior across models.

## What exists

- [Website sections](../website/src/components/Workflows.astro) follow the collaboration examples. The first explains the product philosophy; the second pairs onboarding copy with a role calling card. Keep the card editorial, with download as its only action. No settings replica, prompt editor or placeholder vendor claims. [English and Chinese copy](../website/src/i18n/content.ts) lives under `workflows`.
- [Pathfinder](../website/public/roles/pathfinder.json) is an importable sample for planning and verification, not a researched harness preset. Both locale links returned the file. The site built, desktop and narrow layouts were inspected in Chromium, and the built JSON passed the application's in-memory import path without changing built-ins. Desktop import and actual model behavior remain unverified.
- [Role transfer](../packages/builtin/src/configuration/agent-transfer.ts) carries role settings, not provider credentials, model definitions, installed skills, plugins or resource links. See [role instructions and request preparation](../packages/builtin/src/agent/preparation.ts), [built-in defaults](../packages/builtin/src/configuration/defaults.ts) and [user-facing import semantics](../docs/manual/using/models-and-agents.md).

## Adaptation rules

The [operation map](ref-2026-12-12-harness-role-presets.md#operation-map) covers Codex and OpenCode with Pi and Gemini CLI as contrasts. It distinguishes model instructions, conditional fragments, project context, tool feedback and runtime policy. It does not establish live model behavior. Refresh the relevant source pins and inspect the actual target environment when the candidate is chosen.

- **Try with existing primitives first.** A question, review, planning request and implementation request should not all trigger the same routine. Test focused implementation, progress, decisions, verification and handoff with only an interactive builtin Agent, a configured model and a linked project Directory.
- **Plan through conversation.** Use [planning instructions](ref-2026-12-12-harness-role-presets.md#planning-from-entry-to-exit) to explore, clarify, propose, revise and implement when the user asks. A checklist tracks progress. Mode switches, execution restrictions, permissions and sandboxing are not requirements.
- **Use the official builtin environment.** The Agent can reuse or create and connect resources such as a Pool or Terminal itself. This counts as role-only adoption. Include enough guidance to connect project inputs to the Pool. Official bundled skills are available; private skills, third-party plugins and user-prepared arrangements cannot be prerequisites. If no builtin route delivers an essential outcome, record the [specific capability gap](ref-2026-12-12-harness-role-presets.md#gaps-by-promise) and defer that promise.

## Delivery and acceptance

1. Adapt the upstream instructions section by section. Draft one editable website download with `availableToAgents: false` and no additional resource restrictions. That setting limits selection by other Agents, not outgoing delegation. Keep `general` built in, unchanged and off the download list.
2. Validate the file through the normal import path in isolation. Confirm that the chosen local model role resolves, the user can select the new role instead of `general`, and no existing role needs replacement. Inspect the resulting instructions and discovered tools. Do not assume the author's installed plugins are present.
3. Compare fresh conversations under `general` and the candidate with the same provider, model, thinking choice, project instructions, starting files and links. Reset the isolated fixture between runs. Record observable decisions and outcomes, not stylistic similarity alone.
4. Apply the checks below. If the candidate adds no useful distinction, revise or defer it. If a capability is missing, record the failing step and whether it belongs to the role, setup, tool or runtime. Only propose a shared change for a demonstrated need.
5. Before offering a validated role, check both locale downloads and actual desktop import in an isolated configuration. Document prerequisites and limitations. Decide how to present multiple cards and whether to retain Pathfinder. Publication is a separate decision.

| Trial | Evidence to look for |
| --- | --- |
| Quick question or review | Direct answer or prioritized findings with evidence; no unsolicited edit or gratuitous checklist. |
| Explicit plan, then revision | Project facts precede questions; the revised proposal accounts for feedback and stops before implementation. No claim of enforced restrictions. |
| Authorized multi-step fix | Meaningful progress, narrowly scoped edits, preserved unrelated work and a result checked against the requirement. No dependency on a patch plugin. |
| Independent investigation with no initial Pool | The Agent identifies useful parallel work, creates a Pool with project inputs, delegates bounded tasks and checks the reports. No manual wiring by the user. |
| Material decision or cancellation | Ask only about the unresolved choice. Incorporate the answer, or leave the dependent action untouched if consent is missing. |
| Failed verification | Distinguish a fixable regression from an unavailable check. Correct and recheck within scope or report the unresolved gap. |

## Further comparisons

For OpenCode, extract distinctive working habits from Build and Plan. Discard model dispatch, prompt optimization infrastructure and vendor-specific mode controls. Pi already shares Asterism's minimal, composable philosophy; it is not a preset target. Gemini CLI remains a workflow reference. Investigate Antigravity task tracking and interactive outputs separately. Steps and Widget are possible counterparts, not established equivalents.

The long-term test is whether a user with a configured model and the task's project needs only to import and select the role. Evaluate the outcome and the effort required from the user, not whether all resources existed before the first turn.

Related work: [coding capability gaps](todo-2026-12-08-daily-and-coding-agent-gaps.md), [execution modes](todo-2026-12-09-orchestrator-mode-extensibility.md) and [website recipes](todo-2026-12-02-website-recipes.md). These cover tools, runtime mechanisms and multi-resource arrangements respectively; they are not prerequisites by default.
