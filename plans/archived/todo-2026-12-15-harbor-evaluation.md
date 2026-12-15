# Evaluate Asterism with Harbor

Filed 2026-12-15. Archived after the desktop external route passed a live hello-world check. This document preserves the original alternatives and acceptance checklist, not a claim that all milestones are complete. Remaining work is tracked in the asterism-plugins repository at `plugins/harbor/plans/todo-2026-12-15-terminal-bench.md`.

## Goal and ownership

Run repeatable Harbor trials against a specified Asterism configuration. Preserve the actual prompt assembly, resource discovery, model and tool execution, context management, and history of the paradigm under evaluation. Start with builtin and a single user instruction per trial.

Harbor owns the dataset, trial environment, deadlines, verifier, and score. A Harbor plugin coordinates trials and results. Its builtin integration can depend on `@asterism-app/builtin-api` to assemble the workspace, submit input, recognize completion, and interpret records. Keep these decisions out of the host. Attaching resources alone leaves link direction, the input recipient, and the completion condition unspecified.

## Choose the entry and execution location independently

The entry starts a job. The execution route determines where the evaluated Agent runs. A job may contain many trials.

| Job entry | External Agent | Installed Agent |
| --- | --- | --- |
| Desktop plugin UI | Run the Agent in the desktop backend and inspect the live Session. | Manage the job from the desktop and collect artifacts from each container. |
| Headless plugin entry | Run the same evaluation workflow outside the task environment without a GUI. | Launch the job without a GUI. Harbor starts a separate runtime inside each task environment. |

A future `harbor/evaluate` entry could share job configuration and result handling with the GUI. Like a Home entry, the plugin would interpret its inputs and decide what work to start. The installed route also needs a **single-trial entry** inside the container. That entry receives one task and returns its outcome without launching another job.

Track headless runtime support separately when that work starts. Its scope includes plugin entry discovery, input and output, configuration and data roots, cancellation, and shutdown. CLI syntax and the relationship between Home and headless entry contracts remain open. Desktop evaluation with an external Agent can proceed independently.

## Execution routes

### External Agent with a Harbor Environment resource

Use Harbor's `BaseAgent` in a Python bridge. Associate each active trial with its `BaseEnvironment`. The Asterism plugin creates a Session and links a trial-specific Harbor Environment resource to the Agent. Resource tools operate through the bridge. Return control to Harbor for verification when the run ends. Release the live environment binding on teardown and keep the Session available for review.

This route supports live desktop inspection without packaging Asterism for each task image. Its main costs are remote tool behavior and isolation from the desktop. An `exec`-only prototype measures a shell-only configuration. Before comparing it with Directory runs, assess reuse of the existing file and command implementations inside the container, including edit anchors, search limits, working directories, and cancellation. Record any differences in the evaluation configuration.

### Installed Agent with a portable runtime

Use Harbor's `BaseInstalledAgent` to install or select a compatible runtime in the task environment and invoke the single-trial entry. The builtin integration links a local Directory rooted at the task working directory. Collect trial artifacts before teardown. A desktop job view can reference those artifacts. Restoring a live desktop Session would require separate support.

This route preserves local Directory and shell behavior. It depends on headless execution and a deployable Linux build. Check plugin loading, Node and SQLite support, native modules, ripgrep, and QuickJS assets against the target images. Account for image architecture, installation time, and restricted network access when selecting a distribution method.

## Shared trial workflow

1. Associate the Harbor trial ID with a fresh Session and the target Agent. Record the task and dataset revision, Asterism and plugin versions, selected role, effective model and thinking level, resources, tool policy, and enabled context sources. Keep credentials out of exported metadata.
2. Assemble the resources and directed links before the first request. For custom resources, use [session preparation](../../packages/sdk/src/runtime-sessions.ts) with `CreateAgent`. Subscribe to `AgentTurnEnded` for the target and await subscription readiness before invoking [SubmitAgentInput](../../packages/builtin-api/src/agent.ts) with the task instruction as a user text part. Let builtin resolve the configured model.
3. Match the [turn end](../../packages/builtin-api/src/agent-events.ts) to the submitted input and use its history position and `settled` flag. Preserve `completed`, `failed`, `cancelled`, and `limited` separately from the verifier score. Propagate Harbor cancellation and timeout to the Agent and its environment operations.
4. Read the trial timeline through `plugin.sessions.history` and `readRecords` up to the recorded end position. Use [builtin record contracts](../../packages/builtin-api/src/records.ts) to map messages, tool calls, and outcomes to [ATIF](https://docs.harborframework.com/agents/atif). Identify which usage and cost fields are available for this trial. Preserve missing outcomes and distinguish unavailable metrics from zero.
5. Associate the verifier result, execution status, usage, and trajectory with the trial ID. Keep a link to the original Session where available. Preserve partial evidence on interruption and release trial processes and resources.

## Unattended execution and isolation

The [execution SDK](../../packages/sdk/src/runtime-execution.ts) supports interaction and tool policies. The [builtin controller](../../packages/builtin/src/agent/controller.ts) requests interactive execution for the main Agent unless it was created with the creation-only `CreateAgent` input `unattended: { resourceKind }` ([contract](../../packages/builtin-api/docs/agents.md#run-unattended-when-no-user-is-present)): every request, maintenance included, then runs non-interactive, with only the resource primitives, and with resource calls narrowed to that type. The plugin passes this option through the registered `CreateAgent` contract.

Resource visibility provides context boundaries. Asterism has no OS sandbox. In the external route, account for top-level tools such as `inspect_path` and `resource_create` that can reach the host independently of the linked environment. Check delegated execution if enabled. Use isolated evaluation data and explicitly selected instruction and skill sources. Keep personal settings and long-lived credentials out of task environments. Confirm the isolation boundary before running untrusted tasks.

## Milestones and acceptance

- [ ] Choose one execution route and one entry for the first experiment. Record the target dataset, Harbor version, tool configuration, and any remaining differences from everyday use. Revisit the choice as independent prerequisites land.
- [ ] Run Harbor's `hello-world/hello-world` unattended. Confirm that the submitted instruction reaches the intended Agent and Harbor verifies a change in the same task environment.
- [ ] Exercise cancellation and an unsuccessful task. Distinguish an interrupted run from a completed run with a failing verifier. Confirm cleanup and access to the available trial evidence after teardown.
- [ ] Compare the exported trajectory and usage with the native records for a trial containing a tool call. Confirm that later Session activity stays outside the export.
- [ ] Run a small batch with independent environments. Check attribution of scores, usage, and artifacts across concurrent trials before comparing harness configurations. Decide whether the remaining route or entry adds value for the next experiment.

Harbor references include [custom agents](https://docs.harborframework.com/agents/custom-agents) and the [Pi installed integration](https://github.com/harbor-framework/harbor/blob/main/src/harbor/agents/installed/pi.py). Recheck the selected Harbor version at implementation time.
