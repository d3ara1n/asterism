# Make headless execution independent of the desktop

Filed 2026-12-15. Implementation handoff and disposition record for the runtime extraction in `asterism` and companion updates in `asterism-plugins`. Follow the [Harbor evaluation plan](../todo-2026-12-15-harbor-evaluation.md) separately for benchmark execution.

## P0 — Verify standalone operation and ownership of started work

- [x] **Verify the portable package outside the workspace dependency tree.**
  - **Disposition (fixed & verified)**: `scripts/package-headless.ts` now ships public package manual metadata (such as `@asterism-app/builtin-api/package.json`, `docs`, `examples`) as sibling directories under `packages/` (outside `node_modules`, avoiding pruning by `npm pack`, `npm install --omit=dev`, and container tar filters) plus application manuals. `packages/runtime/src/plugins/packages.ts` resolves bundled public package siblings in `packageManuals()` and scopes dependency checks to active host realms (`["runtime"]` for pure-Node headless).
  - **Verification**: Verified in an isolated `/tmp` directory with only the transitive production dependencies declared in `dist/headless/package.json` (126 packages, zero `@asterism-app/*` in `node_modules`). `entries`, `commands`, and empty `run asterism.builtin/conversation.run --input '{}'` succeeded with zero stderr diagnostics.

- [x] **Define what `start` guarantees after the CLI exits.**
  - **Disposition (removed by subtraction)**: Removed `asterism start` from `packages/headless/src/cli.ts` and `start_entry` from `packages/runtime/src/ipc/`. `EntryContract` stays purely for session topology assembly (reused by GUI Home, headless commands, and protocol adapters), while every CLI invocation goes through `asterism run <command>` with an explicit completion boundary (`task` settles or `stdio` owns stream lifetime). Empty `asterism.builtin/conversation.run` assembles an idle workspace cleanly (`status: "opened"`).

## P1 — Separate runtime operations from host surfaces

- [x] **Unify local and attached dispatch.**
  - **Disposition (merged)**: Added `resolve_command` to the local IPC protocol and introduced a shared `HeadlessTransport` interface (`packages/runtime/src/ipc/client.ts`) implemented by both `LocalIpcClient` and `createLocalHeadlessTransport`. `packages/headless/src/cli.ts` dispatches all commands through a single path with server-owned command resolution.

- [x] **Separate available interaction from execution intent.**
  - **Disposition (reused existing execution primitive)**: Added optional `interactive?: boolean` to `SubmitAgentInput` and `RunConversationCommand` (defaulting to `false` for unattended headless runs), wired per-turn `interactive` into `Agent` controller `execution.run`, and forwarded `interactive` through the `send` tool to child Agents (subagents already pass `interactive: false`). Verified attached desktop runs stay unattended by default and opt into workspace interaction only when `interactive: true`.

- [x] **Verify a third-party interaction client using public imports.**
  - **Disposition (promoted to public builtin-api)**: Moved `QuestionsChanged`, `AnswerQuestion`, `CancelQuestion`, `AskUserResult`, and their schemas/types to `packages/builtin-api/src/questions.ts` (exported from `@asterism-app/builtin-api/contracts`). Updated `packages/headless/src/cli.test.ts` to consume only public `@asterism-app/builtin-api/contracts` imports and verified sibling-session isolation plus automatic cancellation on provider disconnect.

- [x] **Make session activation available independently of renderer watch.**
  - **Disposition (added minimal `sessions.open`)**: Added `SessionServices.open(sessionId): SessionSummary` to wake sleeping sessions (restoring plugin objects and refreshing sleep timers, idempotent on active sessions, rejecting archived sessions with `conflict`). Read-only queries keep sleeping sessions asleep. Verified via `packages/headless/src/cli.test.ts`.

- [x] **Review plugin availability and manual ownership.**
  - **Disposition (decoupled & realm-scoped)**: Decoupled `manualSources` from `renderer` in `packages/runtime/src/boot.ts` so model-facing `Manual` resources remain available in headless runs, filtered `applicationManuals` by existing paths, and scoped `buildPackages` dependency validation by host realms (`["runtime"]` in headless, `["runtime", "renderer"]` in desktop).

## P2 — Reuse builtin behavior and reconcile documentation

- [x] **Keep turn semantics at the observation layer between `conversation.run` and `harbor/trial`.**
  - **Disposition (composed from public message primitives)**: Kept `@asterism-app/builtin-api` centered on message primitives (`SubmitAgentInput`, `AgentInputAccepted`, `CancelAgent`) and boundary observation (`AgentTurnEnded`) without exposing a public turn runner helper; both `RunConversationCommand` (`packages/builtin`) and `HarborTrialCommand` (`asterism-plugins/plugins/harbor`) compose those primitives directly and slice assistant text using `AgentTurnEnded.inputId` and `position`.

- [x] **Reconcile documentation and CLI examples.**
  - **Disposition (updated)**: Updated `docs/development/runtime.md`, `docs/development/plugin-sdk.md`, and `docs/manual/using/headless.md` (removing obsolete `claimInteraction`, `EntryStdio`, `src/headless`, `asterism start`, and invalid relative `"."` directory path examples).

## Manual acceptance

- [x] Manually accept desktop Electron GUI startup, Home entry handoff, and `resources/cli/asterism` attachment against a running desktop window, then archive this plan to `plans/archived/`.
  - **Accepted (2026-12-15)**: Confirmed desktop startup and basic usage work cleanly; archived after fixing `applicationVersion` resolution, CLI symlink handling, `applicationRoot` anchoring, and local IPC framing/stdio lifecycle (`7c363281`).
