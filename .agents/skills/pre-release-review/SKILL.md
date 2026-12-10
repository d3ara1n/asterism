---
name: pre-release-review
description: >-
  Run a multi-facet pre-release audit of commits since the previous release tag
  covering correctness, security, code quality, architecture, documentation, and
  active plans, then coordinate fixes, full validation, and release-scoped commits.
disable-model-invocation: true
---

# Pre-Release Review Workflow

Audit accumulated commits since the last release (or a user-specified base ref) across correctness, security, code quality, architecture, user manuals, engineering docs, and active `plans/`. Use parallel read-only subagents to keep depth high during review, then use coordinator-led hybrid orchestration to fix issues cleanly without cross-slice drift.

## Phase 1: Scope the release delta

1. Check git status and recent tags:
   - `git tag --sort=-creatordate | head -n 15`
   - Default to the latest release or prerelease tag unless the user specifies a different base ref.
2. Inspect all commits in `<base>..HEAD`:
   - `git log --stat --reverse <base>..HEAD`
   - `git diff --shortstat <base>..HEAD`
3. List documentation and active plan inventories (`find docs -maxdepth 3 -type f | sort`, `ls -la plans/`) so nothing is missed.

## Phase 2: Fan out read-only review facets

Partition the commits into **3–6 cohesive, non-overlapping review facets** and run read-only review subagents in parallel.

### Facet-splitting rules

- **Split by contract and architectural boundary, not strictly by folder.** Pair breaking SDK/shared-contract changes with their downstream consumers in the same facet so missing call-site updates are caught immediately.
- **Isolate security-sensitive surfaces** (for example, network listeners, HTTP/WebSocket auth, IPC boundaries, subprocess/Git/filesystem boundaries) in dedicated facets.
- **Always assign one dedicated Documentation & Plans Auditor** covering all commits in `<base>..HEAD` against `docs/manual/**`, `docs/development/**`, `packages/*/docs/**`, and active `plans/todo-*.md`.

### Required brief for every reviewer subagent

- **Read-only discipline**: Inspect commits via `git show <sha>`, `git diff`, and full-file reads; never edit files or mutate repo state.
- **Project alignment**: Follow `AGENTS.md` principles (local processing order, explicit failure exposure without speculative retries/fallbacks, deterministic testing rules, bilingual user-facing copy). For the documentation auditor, read `docs/development/README.md` first and enforce its ownership and placement checks (do not request prose merely because code changed).
- **Required evidence**: Every finding must cite exact `path:line`, root cause, concrete trigger/failure scenario, and suggested fix. Separate:
  1. **Correctness & security** (`P0` blocker/regression, `P1` high, `P2` medium)
  2. **Code quality & architecture** (cohesion, duplication, performance, decomposition, deterministic test gaps)
  3. **Verified solid** (what was checked and confirmed sound)

## Phase 3: Coordinator cross-check and report

1. **Directly verify every `P0` and key `P1` finding** against the actual source files before reporting to eliminate false positives and spot cross-facet interactions.
2. Present a structured, severity-ordered review summary highlighting:
   - Confirmed `P0`/`P1`/`P2` issues and high-value code-quality/architecture improvements.
   - Outdated/contradicted docs, high-signal manual/engineering doc gaps, and completed `plans/todo-*.md` records ready for archiving.
   - Any items that require a product, UX, or external-contract decision versus items that can be fixed directly.
3. Do **not** modify repository files until the user confirms scope (or asks to proceed with fixes or file a `plans/review-<date>-<topic>.md` record).

## Phase 4: Hybrid fix orchestration (avoiding information gaps)

When the user asks to fix findings, balance parallelism against cross-module consistency:

1. **Coordinator triages and lands shared foundations first**:
   - Explicitly skip speculative defensive machinery or low-value churn that conflicts with `AGENTS.md` or hurts readability.
   - If fixes touch shared primitives, public/internal contracts, shared UI components, or shared i18n catalogs used across multiple domains, let the coordinator implement (or lock the interface of) those shared changes first.
   - If total remaining refactors are small or heavily cross-cutting (for example, styling/naming alignment or cross-module helper deduplication), execute them directly in the coordinator rather than splitting.
2. **Parallel worker subagents only for strictly disjoint file sets**:
   - Fan out fixes in parallel only when each batch is substantial and owns **100% non-overlapping files**.
   - Provide each worker with concrete interface contracts, exact file ownership boundaries, and an instruction to run focused unit tests (`npx vitest run <targets>`) without running full builds or committing.
3. **Keep docs synchronized with final code**:
   - Either run the documentation and `plans/` update after code fixes settle, or have the coordinator cross-check doc claims against the final code diff before validation.

## Phase 5: Full validation and scoped commits

1. Review `git status --short` and `git diff --stat` to confirm clean boundaries and no stray files.
2. Run repository-wide verification from the repo root:
   - `npm run check` (`typecheck`, full `vitest run`, and `i18n:check`)
   - `npm run build`
   - Run `npm run test:plugins` as well if plugin loading, build resolution, shared SDK/API identity, or packaging changed.
3. Summarize completed fixes, skipped items (with rationale), and verification results. Do **not** commit automatically.
4. Once the user asks to commit, split into clean Conventional Commits matching `AGENTS.md` release scopes (`app`, `sdk`, `builtin-api`, `plugin-build`, `docs`, `plans`) and required commit trailers, without pushing.
