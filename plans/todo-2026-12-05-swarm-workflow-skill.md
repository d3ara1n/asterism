# Swarm and multi-Agent goal workflow skill

Filed on 2026-12-05. Status: deferred until the `Board` resource and supporting workflow primitives are in place.

## Goal

Express long-running, multi-Agent collaboration patterns (such as Antigravity Swarm–style teamwork or multi-Agent `/goal` execution) as reusable **Skills** rather than hard-coding an organizational mode into a single resource: **skill as workflow + canvas as tools**.

The user converses primarily with one orchestrating Agent. Guided by the Skill, that Agent constructs and maintains the workbench arrangement itself—creating worker Agents and collaboration resources, wiring directed links, inspecting visible topology, assigning responsibilities, and coordinating progress through completion.

## Architecture principles

- **Composition forms paradigms:** Multi-Agent modes (Swarm, Supervisor, Router–Worker, peer review) are composed from orthogonal built-in primitives (`Agent`, `Room`, `Board`, `Directory`, `Subagent Pool`, `Mesh`) plus role/skill instructions, rather than dedicated resources that own a Coordinator.
- **Single-point user interaction:** The user does not manually arrange cards and draw links for every worker; the orchestrating Agent operates the workbench within its captured visibility boundary using top-level resource tools.
- **Flexible phase topologies (`Room` vs. `Board`):** Multi-Agent work does not follow one fixed choreography. For example, a workflow may use `Room` for multi-Agent brainstorming and iterative design review (with selective `[Name](agent:<name>)` wakeups and incremental `read(since)`), and then retire design Agents and `Room` during implementation in favor of directly spawned workers executing a task topology on `Board`.

## Prerequisites

- [x] **Canvas orchestration tools:** `resource_link` for delegated linking/unlinking within captured scope and `resource_inspect` filtered one-hop links (`774c5c60`).
- [x] **Session discussion primitive:** `Room` resource backed by session timeline records, timeline-reconstructed `topic`, and selective `agent:` mention notifications with YAML frontmatter (`35ebd10d`).
- [x] **Workspace isolation skill:** Built-in `git-worktree` skill (`be157855`) and `Directory` Git branch/linked-worktree status (`d481175c`).
- [x] **Project-state synchronization primitive:** `Board` resource — implemented from [archived/todo-2026-12-05-project-board.md](archived/todo-2026-12-05-project-board.md) (timeline-backed `Goal` / `Groups` / `Tasks` DAG, `review`/`refine` loop, strictly targeted notifications, and adaptive pipeline Kanban UI).

## Topics to design when revisiting

- **Skill structure and protocols:** Define clear conventions for orchestrator setup (which resources to create, how to wire access vs. exposure, when to open or retire `Room`s between design and execution phases, how to assign or self-claim `Board` tasks, and how to wire `review`/`refine` loops and user-reserved approval gates).
- **Concurrency and workspace isolation:** Compose the existing `git-worktree` skill with `Board` task partitioning when parallel code-editing workers touch overlapping files.
- **Lifecycle and cleanup:** Define how the orchestrating Agent retires finished design or worker Agents, summarizes final outcomes for the user, and preserves an inspectable session history.
