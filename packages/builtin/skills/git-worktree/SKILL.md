---
name: git-worktree
description: Isolate concurrent Git writers on the same repository using separate worktrees mounted as Directory resources (for parallel Subagent Pool writers, multiple Workbench Agents editing the same repo, or explicit user request). Do NOT use for single-agent sequential edits, read-only parallel tasks (review/research/verification), or setting aside uncommitted edits (use git stash instead).
---

# Git Worktree Workflow

Isolate concurrent writers working on the same Git repository by creating separate linked worktrees and mounting each one as its own `Directory` resource.

## Decision gate

Use this workflow **only** when at least one of these holds:
- **Two or more concurrent writers** will modify or build inside the same Git repository at the same time (for example, parallel write tasks via `Subagent Pool`, multiple Workbench `Agent`s editing the same repo, or another active writer already modifying the main working tree).
- **Explicit user request** asks for a separate Git worktree on disk.

Do **NOT** use this workflow when:
- **At most one writer** is active (`writers <= 1`), including one writer alongside any number of read-only subagents. Work directly in the linked `Directory`.
- **All parallel tasks are read-only** (codebase exploration, review, verification, research). Read-only subagents and agents share the main `Directory` without conflict.
- **You only need to set aside uncommitted local changes** for a single-agent task. Use `git stash` instead.
- **The directory is not a Git repository** or has an unborn `HEAD` with no commits yet.

## Workspace rules

1. **Separate read and write scopes**: Readers and verifiers share the existing `Directory`. Only concurrent writers receive dedicated worktrees.
2. **Allocate slices up front**: Before creating worktrees or dispatching tasks, partition work by file or module boundaries to minimize overlapping edits on shared files, and write down the allocation map: `slice -> branch -> worktree path -> Directory resource -> executor`.
3. **Set an explicit completion contract**: Each writer edits only inside its assigned worktree, runs focused checks there, never touches the main branch or pushes to remotes unless explicitly requested, and reports its branch name, changed files, any commits, and verification results.
4. **Land before cleanup**: Never remove a worktree or delete a temporary branch before its changes are integrated into the target workspace or explicitly retained/discarded by the user.

## Asterism execution workflow

### 1. Prepare worktrees (orchestrator only)

Subagents do not have `resource_create`, so the calling Workbench Agent prepares worktrees before delegating.

- Place worktrees **outside** the source repository root (for example, `../<repo>-wt/<slice>` or a temporary directory) so the source `Directory`'s file watcher, ripgrep search, and `git status` do not scan nested worktrees.
- From the source `Directory`, create each worktree on a dedicated branch (or `--detach` if no branch is needed):
  ```sh
  git worktree add ../<repo>-wt/<slice> -b wt/<slice> <base-ref>
  ```
- Copy only minimal untracked local config required to run checks (such as `.env*`), rather than duplicating large dependency trees indiscriminately.
- Mount each worktree as a `Directory` resource via `resource_create` (`asterism.builtin/directory.create`) with `{ path, mode: "existing", title: "wt: <slice>" }`.

### 2. Allocate and dispatch

- **Parallel one-shot writers (`Subagent Pool`)**:
  - Keep read-only subagents on the existing pool linked to the source `Directory`.
  - **Preferred (hard visibility isolation)**: create a dedicated `Subagent Pool` per write slice via `resource_create` (`asterism.builtin/subagent-pool.create`) with `resources: [<worktreeDirId>, ...readOnlyRefs]`, so each subagent can physically access only its own worktree `Directory` and cannot touch the main repository or sibling worktrees.
  - **Compact fallback (shared write pool)**: if reusing one write pool to limit canvas clutter, keep the source `Directory` unlinked from that pool and specify each task's assigned `Directory` resource ID and path boundary explicitly in its delegation input.
  - Submit all independent write tasks in parallel, then `wait` for completion.
- **Long-running or interactive workers (Workbench `Agent`s)**:
  - Create each worker via `resource_create` (`asterism.builtin/agent.create`) with `resources: [<worktreeDirId>, ...]`.
- **Single-agent explicit worktree**:
  - Work directly inside the newly linked worktree `Directory`.

### 3. Integrate and verify

- Inspect each worktree's `git status`, `git diff`, and commits.
- Integrate changes according to the user's intent:
  - When landing combined work into the main working tree for user review and commit, apply changes cleanly (for example, `git merge --squash` or `git cherry-pick -n` / patch apply on the main `Directory`) without creating unauthorized commits on the main branch.
  - When the user prefers separate branches for review, leave the branches intact and report each branch name, worktree path, and status.
- Run integrated verification in the main `Directory` once changes are landed.

### 4. Safe cleanup (order matters)

Only clean up worktrees whose changes have been integrated, confirmed empty, or explicitly discarded by the user.

1. Ensure all subagent tasks and pending holds on the temporary resources have finished.
2. Call `resource_remove` on temporary `Subagent Pool` and worktree `Directory` resources **before** removing the directory from disk so file watchers and directory handles are released first.
3. Remove the worktree from the source `Directory`:
   ```sh
   git worktree remove <worktree-path>
   ```
4. Delete merged temporary branches only with `git branch -d <branch>` (never `-D` or `git worktree remove --force` unless the user explicitly approves discarding unmerged work).
5. Run `git worktree prune` if stale metadata remains after an external directory removal.
