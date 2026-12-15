# Review durable headless and plugin contracts

Filed 2026-12-15. Deferred design work, not an approved API change. Baseline: asterism 5177332f and asterism-plugins 3cc08af. The [evaluation plan](todo-2026-12-15-harbor-evaluation.md) concerns execution choices; this review concerns what should remain if the evaluator disappears.

## Findings to preserve or challenge

The host now runs without Electron, dispatches CLI commands and supplies interaction availability. The former unattended Agent option was removed. Desktop Home and headless callers can use the builtin ConversationEntry. The SDK counter example also uses entries. These are reasons to consider a common entry surface, not evidence that every option belongs in the SDK. Harbor currently drives a separate session lifecycle; do not infer parity from shared runtime code.

## Review in order

- [ ] Trace one Home invocation, one standalone CLI invocation and one non-Agent plugin through src/headless, src/plugins/entries.ts and packages/sdk/src/entries.ts. Record which behaviors need application-wide state. Separate CLI transport and portable packaging from plugin semantics. Verify a clean Node bundle without Harbor, desktop state or user skills. Check discovery, shutdown, cancellation and interaction-required tools, including nested calls. Distinguish lack of interaction from a sandbox or a restricted Agent role.
- [ ] Compare Entry with a discoverable plugin Call. Identify who selects the entry, who validates input/output, and whether external discoverability, lifecycle or content ownership justifies separate registration. Compare a single invocation protocol with separate start and completion operations. Use actual Home, CLI and counter behavior rather than hypothetical consumers.
- [ ] For wait, open and emit, name the consumer and observable guarantee. Trace a sessionless operation, an opened session with no message, a completed turn, a lost observer and a caller abort. Decide who owns work after handoff, whether progress is optional, and how failure differs from cancellation. Keep turn settlement, initial resource links, selection and text extraction in builtin. Do not require every plugin to start a session.
- [ ] Review packages/sdk/src/runtime-telemetry.ts against the ledger. Define the session boundary, attribution to children and maintenance, tool counts, elapsed versus summed duration, cached tokens, partial costs and missing versus zero values. Identify consumers for each field. Keep trajectory formatting and trial accounting outside the host.
- [ ] Assess the replacement of StartAgentSession and the removed unattended path for external callers. Check installed and development CLI parity, SDK identity and the minimum package versions. Keep benchmark names out of generic examples where they add no coverage.

## Exit criteria

For each surface record keep, narrow, move or remove, with a real caller, a failure case, an alternative and compatibility impact. Show that replacing builtin does not require host knowledge of Agent turns and that removing Harbor leaves a coherent product. Obtain decisions on public behavior before implementation. Verify meaningful branches at the owning boundary, run opt-in packaging/loading integration where affected, and manually accept Home handoff. Put accepted semantics in owning contracts and engineering docs; archive the review only after disposition.
