# Create independent work sessions through Session Manager

Filed: 2026-12-22 · [Unattended agentic workflows](epic-2026-12-22-unattended-agentic-workflows.md)

An Agent or Reactor with a linked Session Manager should be able to start a specialist's work without asking a person to open a new session. The specialist needs an independent workbench, not another Agent card in the caller's session or a temporary pool task. The caller should be free to finish its turn as soon as the handoff is accepted.

## Starting point

[Session Manager](../docs/manual/using/resources/session-manager.md) already exposes the workspace catalog, history and selected state changes. Compare its [tool contracts](../packages/builtin/src/sessions/contract.ts) with the [conversation entry](../packages/builtin-api/src/agent.ts), [entry implementation](../packages/builtin/src/agent/runtime.ts) and [SDK session services](../packages/sdk/src/runtime-sessions.ts). Reuse session assembly rather than launching a CLI process or duplicating the headless command's wait for a reply.

## Decisions before implementation

- Define how the caller discovers and selects an initial arrangement. Compare a saved template with an explicit role, project directory and resource selection. Determine how to designate the receiving Agent when more than one is present. Keep role availability and delegation rules consistent with Agent creation.
- Provide the assignment, relevant source references and acceptance criteria without copying the caller's conversation. Preserve who delegated the work. The conversation entry currently treats its first prompt as user input; a delegated instruction must not become a user instruction by accident.
- Make the new session's resources and links explicit. A reference to a resource is not access to it. Separate sessions pointing at the same directory still edit the same files; choosing an isolated worktree belongs to the working arrangement.
- Distinguish session creation, initial input acceptance and eventual work completion. Return stable session and recipient identities and make any unstarted work discoverable. Decide whether creating an idle arrangement is needed. Creation alone does not establish a permanent message route.

## Handoff check

From a Reactor in the Router role and from an Agent, start a session with a distinct role and project resources. Inspect its initial input, attribution and visible resources. Let the initiating turn finish and verify the specialist can continue independently. Check what the caller can establish when setup fails or the specialist fails after accepting work. Use the [cross-session follow-up plan](todo-2026-12-22-cross-session-follow-up.md) for reports and subsequent instructions.
