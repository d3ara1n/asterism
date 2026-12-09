# Orchestrator and execution-mode extensibility in builtin

Filed: 2026-12-09. Status: deferred; depends on tool `effect` policy filtering and should be shaped alongside the first concrete plugin consumer.

## Goal

Expose minimal, paradigm-neutral extension points from `@asterism-app/builtin` / `@asterism-app/builtin-api` so external plugins (such as official companion plugins in `asterism-plugins`) can implement higher-level single-Agent execution modes—especially **seamless, Orchestrator-style Planner–Executor workflows**—without hard-coding specific coding workflows into `builtin`.

Rather than requiring manual Plan / Build toggling on every turn, the target user experience is an Antigravity-style "select once" orchestrator mode: the user converses with one Agent, while planning (read-only analysis, design, and recovery) and execution (code edits, builds, and tests) are coordinated under the hood with distinct model roles, thinking levels, and tool constraints.

## Why Asterism's implementation must differ from vendor-native orchestrators

Vendor-integrated orchestrators (for example, Antigravity's Orchestrator pairing Gemini 4 Neon and Hydrogen) can hand off frequently within one shared prompt because the vendor controls both models, quota pools, and inference infrastructure.

Asterism operates over user-configured, multi-provider APIs (Anthropic, OpenAI, Gemini, relays) with strict transparency and attribution principles:

- **Prompt cache locality:** Switching between two different models turn-by-turn inside one growing conversation invalidates provider prompt caches on every switch, which can negate or reverse cost savings on pay-per-token APIs.
- **No implicit cross-model handoff training:** Arbitrary user-selected model pairs are not jointly trained for mid-turn baton passing; frequent ping-pong increases misalignment.
- **Explicit history and accounting:** Every model call must remain attributable in immutable history and the host usage ledger—no hidden routing or silent fallback.

### Candidate cache-aware orchestration strategies (for the first plugin consumer)

An Orchestrator plugin built on `builtin` extension points can evaluate and choose among cache-aware strategies rather than naive per-turn routing:

1. **Coarse-grained implicit phase switching:** Keep one conversation, but switch between an internal read-only planning phase (`smart`/`heavy` role, `effect: read`) and an execution phase (`default`/`fast` role, `effect: read|write`) via explicit phase-transition tools or signals—minimizing switches so each phase amortizes its own prompt cache while hiding manual Plan/Build babysitting from the user.
2. **Warm shadow executor context:** Keep the Planner on the user-facing conversation (preserving a continuously warm planner cache) while dispatching execution bursts to a plugin-managed, reusable internal executor context that preserves its own warm executor cache and returns concise diffs/outcomes to the Planner—delivering a single-Agent UX with no canvas clutter.
3. **Single-model thinking modulation:** Keep one configured model/provider (preserving prompt cache across phases where the provider allows it) while modulating `thinking` depth and tool `effect` constraints between planning and routine execution.

## Prerequisites

- [ ] **Tool `effect` and tool-name policy filtering**: extend `AgentRole` / execution policy beyond resource `kind` to filter by tool `effect` (`read` vs `write`) or tool name, enforcing true read-only roles (`explorer`, `reviewer`, `researcher`, `advisor`) and read-only planning phases independently of prompt instructions.

## Proposed extension surface in `@asterism-app/builtin` / `@asterism-app/builtin-api`

Follow *shape capabilities from current real consumers*—keep these boundaries tentative until validated by the first companion plugin:

1. **Request-boundary execution override hook:** Allow a registered execution mode to participate at each Agent request boundary alongside `defineAgentPreparer` and `defineAgentContextTransform`, supplying:
   - Effective `LanguageModelTarget` override (or `ModelRole` + `thinking` resolution) for that request;
   - Additional request-scoped tool filtering (for example, narrowing to `effect: "read"` during planning);
   - Phase-specific prompt blocks and mode-owned top-level/phase tools (such as phase handoff or escalation triggers).
   - Host/builtin guarantees remain intact: captured resource visibility is never broadened, and each request records its actual resolved model, thinking level, and usage in history and the ledger.
2. **Mode registration, persisted Agent state, and lightweight UI surface:** Allow plugins to register selectable Agent execution modes (or composite selections alongside the Agent/model picker), persist mode/phase state per Agent through existing plugin-owned current-data contracts, and render a compact live phase badge (for example, `Planning` / `Executing`) so the process stays transparent even when manual toggles are hidden.
3. **Optional internal execution-loop reuse (if the warm shadow executor strategy is selected):** Allow a mode plugin to invoke a bounded internal execution loop scoped to the owning Agent's captured resource visibility without creating extra workbench cards, while still attributing every call to the session and ledger.

## Open questions to settle when implementing

- **Primary cache-aware strategy:** Benchmark real cost, latency, and quality across Anthropic, OpenAI, and Gemini APIs to decide whether the first companion plugin (for example, `@asterism-plugins/orchestrator`) should lead with coarse-grained phase switching, a warm shadow executor, or thinking modulation.
- **Entry point UX:** Determine whether modes appear as a mode selector on the Agent composer, as composite entries in the Agent/model picker, or as plugin-contributed Agent presets (and whether an optional manual Plan/Build override should coexist for users who want explicit control).
- **Workbench `ModelRole` fallback consistency:** Subagent execution (`packages/builtin/src/subagents/execution.ts`) falls back to the `default` role's model (keeping the target role's `thinking`) when a non-default role has `model: null`, whereas Workbench Agent resolution (`packages/builtin/src/agent/selection.ts`) currently fails with `model_unavailable`. Decide whether modes and Workbench Agents should align with that fallback or require explicit role configuration.
- **Timeline presentation:** Decide how phase transitions and per-request model changes are rendered cleanly in the conversation timeline without noisy boilerplate.
