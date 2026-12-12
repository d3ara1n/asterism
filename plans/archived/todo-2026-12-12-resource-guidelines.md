# Resource guidelines in Agent requests

Filed 2026-12-12. Status: completed independently of the [website role downloads](../todo-2026-12-12-harness-role-presets.md).

**Disposition:** The accepted design delivers optional SDK resource guidelines through default `resource_inspect` alongside the instance's visible links and available tools. Each inspection stands alone. The proposal below for per-request prompt injection, kind deduplication, and selection by receiver was not adopted. Creation guidance covers initial Pool inputs. Existing inspection records retain their original results.

## Original proposal

## Goal

Let a resource explain the facts a model needs to use it across operations, in requests where that resource is available. The same facts should reach any compatible role without repeating them in every role, loading a specialist skill or choosing a prompt by model name. The first consumer is Subagent Pool: a model should understand whose links supply a delegated task's working context.

Keep three questions separate:

| When the model needs the answer | Owner | Pool example |
| --- | --- | --- |
| Before the object exists: what will creation connect? | Creation description, guidelines and input contract | Which resource IDs can be supplied and what omitting them means. |
| While the object is available: how does it work across operations? | Resource guidelines, conditional on request visibility | The Pool supplies the links used by its tasks. A caller's project link alone does not supply it to the Pool. |
| At the point of use: what can I call and what comes back? | Current resource state, links and discovered tool contracts | Inspect incoming links on this instance. Waiting returns terminal states; checking a task returns its report. |

Role instructions decide when to delegate. Skills can teach a collaboration procedure. Resource guidelines describe the primitive, not a preferred workflow, a permission policy or a list of tools that might not be installed.

## Existing paths to inspect

- The [SDK contracts](../../packages/sdk/src/module-contract.ts) give tools guidelines. A resource contract identifies a kind and state schema. The [agent catalog](../../packages/sdk/src/runtime-agent-catalog.ts) has global instructions and linked resource skill providers, but no corresponding resource guideline contribution.
- [Builtin request assembly](../../packages/builtin/src/agent/preparation.ts) collects linked resources for context files and skills, then prepares and projects prompt blocks. [Workbench requests](../../packages/builtin/src/agent/controller.ts) and [delegated requests](../../packages/builtin/src/subagents/execution.ts) have different receivers and execution policies. Check the actual [discovery path](../../src/execution/capabilities.ts) before choosing an input for visibility. A raw link list alone may not describe the effective set.
- The [Pool creation entry](../../packages/builtin/src/runtime.ts) exposes `resources` and passes it to creation options. The [Pool contract](../../packages/builtin/src/subagents/contract.ts) describes task operations. The [parallel research skill](../../packages/builtin/skills/parallel-research/SKILL.md) explains wiring, but general use of a Pool does not imply that this skill was loaded.

## Work

1. **Clarify creation first.** Review the model-facing creation entry separately from the UI form. Put the link direction and default behavior where a model choosing creation inputs can see them. Check the actual creation and linking paths, including later links to an existing Pool. Guidance conditional on an existing resource cannot solve a pre-creation question.
2. **Design the smallest contribution contract.** Start with short, optional English text owned by the resource implementation, shared across instances of a kind. Evaluate existing registration and prompt composition paths before adding public API. Resolve the SDK versus builtin-api boundary with the user before implementing it. Keep tools independent of resources. No provider or model branching, role template language, per-instance prompt scripts or new persisted state is required by this case.
3. **Project only applicable guidance.** Proposed behavior: select contributions using the same captured receiver scope as discovery, once per applicable kind in stable order, with plugin and resource-kind provenance. Distinguish guidance from user context and role instructions. Keep instance IDs, current links and mutable facts in discovery. Verify how effective resource policy, preparers, prompt estimates and actual request projection interact. Settle the precise inclusion rule for a visible instance with no usable operations before coding.
4. **Review builtin copy.** Start with Pool, then inventory the other builtin resources for facts spanning operations. For example, consider Terminal's shared shell lifetime versus Directory's fresh command processes. Leave a resource without guidance when its contracts already explain everything needed. Remove duplicate descriptions only after checking their original audience still receives the necessary facts. Keep existing skill procedures where they teach a method.
5. **Check delivery and document the contract.** Verify filtered selection, deduplication, link changes and independent receivers at the owning boundary. Inspect actual model-facing projections for the scenarios below. Avoid tests that only assert English wording. Run the relevant project typechecks and focused tests; follow the project's plugin integration requirements if the implementation touches plugin loading or shared package identity. Document the accepted authoring and discovery behavior with its owner.

## Pool copy to evaluate

Draft wording, subject to verification against the implementation:

- **Creation:** “The optional `resources` list links resources currently available to you to the new Pool. Each listed resource is an input to the Pool. Omitting the list creates a Pool without those inputs.”
- **Visible Pool:** “Delegated tasks use the Pool's incoming resource links. Resources linked only to the delegating Agent are not inherited. For a project task, the Directory is the source of the link and the Pool is the receiver. The Pool's incoming links are visible through resource inspection.”

The role can then express the choice to delegate without maintaining a second description of the link model.

## Acceptance scenarios

- With only a Directory, the model can discover how to supply it when creating a Pool. No Pool guideline is in the request merely because the creation entry exists.
- With a Pool but no Directory linked to it, the caller can distinguish its own project access from the Pool's and identify the missing link. A text-only delegated task does not require a project link.
- With two Pools, the general explanation appears once. Inspection distinguishes their incoming links. A subagent gets guidance for its own effective resources, not the parent Agent's set.
- Creation, linking and detachment affect subsequent request snapshots. Removing the last eligible instance removes its guidance without changing the current response, tool batch or historical records.
- Changing the model alone does not select different resource guidance. Installing a plugin without making a resource available adds no resource-specific prompt text.
