# Asterism evaluation with Harbor

Filed 2026-12-15. Completed. The project owner confirmed that the Harbor evaluation finished.

## Execution route

Harbor manages the dataset, task environments, deadlines, verification and scoring. The companion plugin in `asterism-plugins/plugins/harbor` provides desktop job management and a single-trial headless command. Harbor can also launch jobs from its CLI.

The evaluation uses Harbor's installed-agent route. `BaseInstalledAgent` stages a portable Linux runtime and the plugin in the task environment. Each trial uses a fresh data directory, explicit host and builtin configurations, and disabled personal skills. The task environment provides isolation. Running the Agent there preserves local Directory and shell behavior for the files the verifier checks. The alternative desktop Agent with a remote environment bridge was dropped.

## Host and plugin responsibilities

The [headless contracts](todo-2026-12-15-headless-contracts.md) separate commands from entries. The plugin's `asterism.harbor/trial` command invokes the builtin `ConversationEntry` to create a Session with a Directory rooted at the task working directory. It submits one non-interactive user instruction and observes the Agent's turn end. Builtin owns prompt assembly, resource discovery, model and tool execution, context management and history.

The plugin exports an ATIF trajectory and trial metadata. Completed and limited turns proceed to grading. A failed or cancelled turn produces a command error after the requested artifacts are written. The Agent's end reason and Harbor's verifier reward have distinct meanings.

## Evidence and scope

The completion confirmation covers the evaluation. This record contains no dataset revision, run identifiers, scores or submission status. The original acceptance checklist covered an unattended hello-world run, cancellation and failure handling, trajectory and usage reconciliation, and attribution across concurrent trials. Individual check results were not supplied at closure.

The companion record in `asterism-plugins/plugins/harbor/plans/archived/todo-2026-12-15-native-fidelity.md` describes the comparison with builtin execution and the limits of the evidence.
