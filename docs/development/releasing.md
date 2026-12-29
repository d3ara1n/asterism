# Release operations

Release operations preserve one explicit source commit, complete artifacts, and an accepted update/data path. Implementation completion and real installed acceptance are separate.

## Publish plugin development packages

The SDK, built-in public API, and standalone plugin artifact builder are npm packages under the `@asterism-app` scope, published by the application Release workflow from the same source commit. The application and its internal implementation packages remain private npm workspaces.

The root package manifest owns the ordered public-package catalogue and its release-input format. Collection reads that declaration from the selected source commit. Candidates predating this explicit artifact release flow are rejected; promotion does not adapt historical package layouts or omit missing packages.

Each package versions independently with semantic versioning under standard Conventional Commits rules for its public API contract. The baseline is the nearest published version whose recorded npm `gitHead` lies on the source's first-parent history. Commits after it whose comma-separated scope list includes the package's directory name (`sdk`, `builtin-api`, `plugin-build`) raise its version once by their highest level: breaking raises major, features raise minor, and fixes/refactors/performance improvements raise patch. Changed file paths do not determine package versions. Without such commits or changed release-paired example dependencies, the package keeps its published version and is not republished; an application release does not imply a package release. Source `package.json` versions are not authoritative; the workflow writes computed versions into the build and publication checkouts without committing them.

Complete examples target the public-package versions selected for their containing application release. The version writer stamps their development dependencies, including self-pins, while retaining compatibility peer ranges and ordinary dependencies. The planner compares each owner's example dependencies with the publications paired at that owner's baseline source. A changed pairing adds a patch release unless direct changes already require publication, and propagates through the catalogue in dependency order. This comparison uses source history rather than a dependency's pending publish flag, so an interrupted publication can resume without missing downstream example changes. A new public dependency with no earlier pairing also establishes a new example release. The catalogue orders these dependencies before consumers.

Distribution tags follow the application channels. A prerelease publishes changed packages under `next`; promotion builds the same commit, reuses the versions its prerelease published, and moves `latest` to them. Developers targeting the stable application install `@latest`, and those targeting the preview application install `@next`; each resolves to the packages matching that channel's newest application. Release notes list the matching package versions. Promotion fails when a package has changes its prerelease did not publish.

The artifact builder publishes before the authoring packages; the SDK publishes before the built-in API, which declares it as a peer. Changed-package publication installs dependencies once; emitting packages own their build through `prepack`. A dist-tag-only promotion does not install or build the authoring tool. A package's first publication is manual so that a registry baseline exists. Re-running a failed publish job reuses an existing version only when its recorded `gitHead` matches the selected publication source. A missing or different source fails explicitly. Initial manual publication should use committed package inputs; a `gitHead` recorded from a dirty checkout does not identify its uncommitted contents.

The workflow authenticates through npm trusted publishing. For each package, register `release.yml` with publish permission and `promote.yml` with dist-tag permission; npm validates the calling workflow of a reusable workflow. Trusted publishing from a public repository generates provenance automatically.

## Prepare signing and repository access

The release repository is `d3ara1n/asterism`. Clients read public assets anonymously and contain no GitHub credentials.

Configure `MAC_SIGNING_P12` and `MAC_SIGNING_P12_PASSWORD` in Actions secrets. Use the same fixed macOS signing identity across releases. The workflow imports it into a temporary keychain and cleans up afterward.

Keep the private key outside the repository. Ordinary checks do not need signing secrets.

## Configure crash reporting

Basic error reporting defaults on for a fresh packaged install, with a first-launch notice and opt-out. Existing installations keep their basic reporting choice; unpackaged runs and existing installations without a saved preference default off. Native crash dumps require a separate opt-in and a restart. Turning either setting off stops new uploads for that setting immediately; restart to stop local native dump collection. Each native dump opt-in uses a separate local dump directory so a later opt-in does not submit files from an earlier period.

The main process assigns the Sentry environment: unpackaged development and preview runs use `development`, and packaged builds, including locally built installers, use `production`. Both use the same project and public DSN. Use the Environment filter in Sentry to view production issues without development events.

Set `SENTRY_AUTH_TOKEN` in GitHub Actions to enable source map uploads to `gravitylab/asterism`. The release workflow injects matching debug IDs and uploads source maps before packaging; installers exclude the maps. Without the secret the workflow skips upload and still packages the app. The token belongs only in CI, never in a local build or in application code.

## Prepare What's New

Every application release has an English and Simplified Chinese edition. It belongs to the target release, not to the user's installation history. Preview compares with the last published preview on the selected first-parent history, including across changes of target version. Stable compares with the last stable through the selected preview, never through later main changes. A first edition has no baseline. A stable edition is a fresh account of the capabilities that survived, not concatenated preview notes. GitHub's commit-based changelog, comparison link and package list remain separate.

Use a full main checkout with tags, the workspace dependencies installed, GitHub CLI read access and access to the public npm registry. The [release skill](../../.agents/skills/release/SKILL.md) is optional.

| Local operation | Preview | Stable |
| --- | --- | --- |
| Determine range and versions | `npm run release:plan` | `npm run release:plan -- <published-preview-tag>` |
| Validate and assemble client assets | `npm run release:check` | `npm run release:check -- <published-preview-tag>` |

Both commands collect fresh publication history, run the application and package planners, and make no remote changes. They use committed source, not working tree changes. **Preview source** is the most recent first-parent commit affecting paths outside `releases/`. **Stable source** is the exact published candidate. This separates the commit containing the materials from the commit being tested and built.

Create `releases/<version>/whats-new.json` at the printed path. Start with the printed object containing `sourceSha`, `previousTag` and `previousSha` (both previous fields are null without a baseline). Add `content`:

- `channel` is `prerelease` or `stable`. Every piece of copy is an object with nonblank `en` and `zh-Hans` plain text. Write in the product's terms. Express user-visible results, platform limits and upgrade steps.
- `sections` is an ordered, nonempty array. Each `kind` occurs once at most: `upgrade`, `features`, `improvements`, `fixes`, `removals`. Put required action first. A section's nonempty `items` array contains entries with `description` copy, optional `title` copy and optional `platforms` (a nonempty list drawn from `macOS`, `Windows`, `Linux`).
- Preview: mark one to three entries with `highlight: true` for the small view, in reading order. Omit headline, summary and artwork.
- Stable: supply `headline` and `summary` copy instead of item highlights. Include a 9:4 `cover.webp` (1440 × 640 recommended) and keep its editable source alongside it. Make one illustration work at both sizes and in both languages. The art direction is open. Keep translated writing in the UI.

The [preview study](../../.agents/skills/release/references/preview/whats-new.json) and [stable study](../../.agents/skills/release/references/stable/whats-new.json) illustrate the two **output** documents. Use only their `content` structure in a draft. The staging tool supplies the version from the planner, keeps the previous tag and omits the source hashes from the client asset.

Review the assembled assets in `.local/release/<version>/` after `release:check`. Compare both languages, highlights or theme, platform limits and upgrade instructions against the selected source. Inspect the exported stable artwork at both popover and dialog widths. Recheck after edits. Verify the in-app experience separately on [installed builds](#accept-installed-updates).

Commit only the approved version directory in a separate non-release commit, such as `docs(releases): prepare ...`. Push to main and dispatch the appropriate workflow only when authorized. CI stages the approved content from the workflow revision before switching to the build source. It checks the version directory, source, comparison range, channel, bilingual structure and required cover. If the plan changes, review the new range locally rather than transplanting the old approval. Material-only edits before publication do not require a new candidate.

The workflow uploads `whats-new.json` and, for stable, `cover.webp` as release assets alongside installers. The updater loads the edition independently of the installer. It matches the target version and GitHub channel before displaying copy. Missing or incompatible content leaves the GitHub link and installation flow available; an unavailable image does not hide the writing. Clients without this reader must first upgrade to a version containing it.

## Publish a prerelease

Integrate checked changes into main using Conventional Commits. Prepare and commit the preview materials. Manually run the Release workflow on main to publish a prerelease if there are eligible new commits.

Collection records inputs outside the checkout. After staging the edition on the workflow revision, preparation checks out the selected source, installs its dependencies, writes planned versions and runs checks. CI and release preparation share `npm run check`; release preparation also explicitly runs the separate plugin build/load integration suite. With no published baseline, the first target is `0.1.0`. Later runs skip before dependency installation when no release-triggering changes exist.

Each release build runs `npm run test:plugin-install` on its target platform. The check uses bundled pnpm, Electron in Node mode, a loopback registry and disposable configuration, caches and installation files. It exercises tag resolution, frozen installation, build approvals and delivery of installed plugin styles and modules through the shared asset reader. It does not exercise Chromium. In the installed application, verify marketplace installation, restart, plugin UI and same-channel reinstallation, including on Windows.

Each platform build uploads installers and update metadata as Actions artifacts. A single publication job runs after every platform succeeds, downloads the complete artifact set, and publishes the matching npm packages before creating a GitHub Release. macOS uses DMG and update ZIP, Windows uses NSIS, and Linux uses AppImage.

Release assets use fixed platform and architecture names, such as `Asterism-mac-arm64.dmg`, without a version in the filename. The release tag, application metadata, and updater metadata retain the version. The website recommends only the latest stable release through GitHub’s `/releases/latest/download/` links, so publishing does not require a website deployment. A candidate promoted to stable must include the fixed-name packaging configuration; promotion builds the candidate’s source, not the current main checkout.

Application builds reject test sources and Vitest in runtime module graphs. Bundled plugins are explicitly built before host packaging. Their completed output and package metadata are distributed without sources; example build outputs are excluded. Before signing, packaging verifies bundled artifact entries, that each declared runtime dependency resolves from the packaged tree, and declared manual directories, including those of provided public libraries. These checks inspect compiled inputs and packaged files; they do not establish GUI acceptance.

The publication job creates a draft, uploads all assets, and makes the release public only after upload succeeds. On failure it attempts to remove only the draft created by that step; it preserves published releases. GitHub and npm do not share a transaction, so npm packages can already be published if a later GitHub operation fails.

## Publish the desktop update index

After a preview or stable release becomes public, **Publish update index** reads all GitHub Releases with the workflow token. It writes `updates.json` to the independent `updates` branch, creating the branch without a parent on first publication. Each field (`stable`, `prerelease`) holds the highest SemVer tag carrying that GitHub release flag, or `null` if the channel has no published version. Drafts and non-version tags are excluded. A later promotion must not hide a higher preview for a different target.

The index is separate from both the application source and the website. The workflow needs permission to create and advance `updates`. If publication fails, the release stays public and clients keep seeing the previous index, if any. Run **Publish update index** manually on `main` to initialize or repair it, or after withdrawing or reclassifying a release. This rebuilds the index without publishing packages or installers. Check the [public index](https://raw.githubusercontent.com/d3ara1n/asterism/updates/updates.json) against the published tags, allowing for GitHub cache propagation.

## Compute versions and notes

Use main’s first-parent commits, including direct commits and squash results. Version impact, publication eligibility, and note inclusion are separate classifications.

Commit scopes isolate release targets without inspecting touched file paths: use `app` for the desktop application (including private bundled workspaces such as `packages/builtin` and `packages/ui`) and each public package directory name from `asterismRelease.packages` (`sdk`, `builtin-api`, `plugin-build`), separated by commas when multiple targets share the same impact level. Commits without a recognized release scope do not trigger a release or change any target version.

Breaking changes raise major, features raise minor, and fixes/refactors/performance improvements raise patch. Maintenance types (`docs`, `chore`, `ci`, `test`, `build`, and uncategorized commits) can appear in the next eligible release notes without triggering a release by themselves.

Public packages follow standard Conventional Commits SemVer semantics for their public API contracts. For `app`, mark a commit breaking (`!` or `BREAKING CHANGE:`) only when users or runtime environments face an incompatible change that cannot upgrade seamlessly—such as requiring manual migration or data reset, removing automatic migration support, breaking external user workflows or formats, breaking host compatibility with installed plugins, or raising minimum OS requirements. Seamless automatic migrations and user-invisible internal rewrites are not `app` major changes.

Published, non-draft release tags on the selected history establish baselines. An unpublished tag does not. The first target is fixed regardless of earlier development breaking changes.

Repository version tags reserve their versions independently of publication. When withdrawing a release, keep its tag: clients may already have installed its code and migrated their data. A new preview advances past retained preview numbers for the same target. A retained stable tag prevents publishing that version again. Removing both the release and the tag erases this evidence.

Any qualifying commit matching `app` or a public package makes a prerelease run eligible to publish. After the application baseline, accumulate only commits matching `app` and apply their highest impact once (defaulting to a patch target when only public packages changed), preserving any already published higher prerelease target in the current cycle. Repeated candidates for one target increment the prerelease ordinal; a new target starts its ordinal again. Already published commits do not become new merely because an older candidate is later promoted.

Prerelease notes cover new commits since the latest applicable published release. Stable notes cover the whole range since the previous stable release through the promoted commit. Deduplicate by commit SHA.

Each category displays its latest 20 commits at most. Categories with additional commits show the omitted count and direct readers to the Full Changelog link. Version calculation and publication eligibility use the complete commit range.

## Promote a candidate

Prepare and commit the stable edition for a tested prerelease tag, then run Promote Release with that tag. The workflow builds that exact commit and removes its prerelease suffix.

The resulting stable version must exceed existing stable releases. A higher preview tag for the same target blocks promotion even if its release was withdrawn. Publish and test a newer candidate instead. After a successful promotion, the website and desktop update index publish independently; repair a failed publication without repeating the promotion.

Promotion reads stable materials from main without including later main changes in the application. A failed build creates no release. If publication cleanup cannot reach GitHub or the runner is terminated before cleanup, inspect any remaining draft before retrying; manual remote cleanup requires explicit authorization.

## Assemble the desktop payload

The desktop Node bundles and the built-in plugin report external package imports as build output. The release includes those roots and their installed npm dependency closure, rather than the entire development workspace. Browser bundles contribute assets, not copies of their npm source packages. Runtime consumers that launch an OS tool or publish manuals own those inputs separately.

The bundled plugin resolves imports through `app.asar`, like the desktop host. Only native packages detected by electron-builder and inputs that an OS process uses as real paths, such as command launchers and searchable manuals, are unpacked. Keep public examples as authored content. Do not introduce per-library pruning rules to reduce the size of a release.

Build on the target OS and architecture with npm optional dependencies enabled. npm prepares the Node-API bindings: the directory watcher uses its platform package, and node-pty uses a macOS or Windows prebuild or compiles locally on Linux. Desktop packaging selects those bindings without rebuilding them for Electron. Revisit this policy before adding an addon tied to a specific Node or Electron ABI.

## Accept installed updates

Before sharing builds with users, verify consecutive installed versions on the actual distribution platforms: first install, model setup, a saved task, download, restart replacement, and retained data.

On Windows, accept both a current-user and an all-users in-app update, including an existing custom installation path. The updater should keep the registered scope and path, show installation progress, and relaunch without a completion prompt. All-users updates may request UAC. Opening the Setup EXE directly still uses the assisted wizard.

Check native helpers inside the installed artifact. macOS releases use a fixed self-signed identity. The native updater validates the new application against the installed application's designated requirement, which binds the application identifier and signing certificate hash. Users do not need to import the signing certificate. CI keychain trust supports signing on the build machine.

Gatekeeper first-launch checks are separate from update signature continuity. Verify first launch and updating on an ordinary user installation; an ad-hoc local package does not validate the fixed-certificate update path.

Verify stable/prerelease selection without downgrade and a real format-changing update with recovery. Use isolated data and representative migration fixtures.

First user distribution establishes continuous data compatibility, including prereleases shared with friends. Pending GUI and platform acceptance stays in its plan; a successful implementation commit is not acceptance evidence.
