# Evaluate Git and external editor integrations for Asterism Helper

Filed 2026-12-18. Deferred until the first Helper consumer (sudo Askpass) establishes the external process contract.

Evaluate each workflow independently. The host should route requests to a resource without interpreting Git or editor behavior. A plugin should own the editing interaction and the result returned to the waiting process.

- [ ] **Git editors.** Consider `GIT_EDITOR` for commit messages and `GIT_SEQUENCE_EDITOR` for interactive rebase instructions. Check how a linked Directory can represent the actual file Git supplies, including Git metadata outside a worktree. Distinguish saving a file from accepting the edit and allowing Git to continue.
- [ ] **External editor.** Consider `EDITOR` and `VISUAL` for commands launched from a Directory. Determine how to resolve paths relative to the invoking process, handle unsupported arguments or files outside the resource, and preserve existing user editor choices.

For each candidate, decide where to opt in, how to identify the requesting execution, and what completes or cancels the request. Verify that concurrent requests for the same file settle independently, cancellation does not report success, and a disconnected process leaves no pending interaction. Use isolated temporary repositories and files; do not change global Git or shell configuration.
