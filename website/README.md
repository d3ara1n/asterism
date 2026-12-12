# Asterism website

The public landing page, built with Astro as a static site for GitHub Pages. English is served at `/` and Chinese at `/zh/`; all copy lives in `src/i18n/content.ts`.

`public/about.md` is an English article that describes Asterism for AI agents. The page's prompt section links to it, and `public/llms.txt` indexes it with the manual and source links. Both locales point to the same English article. Keep its facts consistent with the application and the manual, and update its date line when the content changes.

```sh
npm install
npm run dev      # local preview
npm run build    # type check and write dist/
```

`SITE_URL` and `SITE_BASE` override the deployed origin and path. The defaults target the custom domain at `/`; a project page without a custom domain uses `SITE_BASE=/asterism/`.

The constellation mark is rendered from `packages/ui/src/brand/geometry.ts`, so the site builds from a repository checkout that includes that file.

## Agent role downloads

The homepage and static `/roles/{id}.json` endpoints share the English prompt files and metadata in `src/roles/`. The same download serves both locales. The site builds offline from these sources; visitors need no access to the upstream repositories. The JSON contains one editable builtin Agent configuration using the local `default` model role. It has no model credentials, tool installation or enforced planning mode.

| Role | Upstream inputs | Adaptation |
| --- | --- | --- |
| Codex | [GPT-5.5 instructions template](https://github.com/openai/codex/blob/rust-v0.177.3/codex-rs/models-manager/models.json), [Default and Plan](https://github.com/openai/codex/tree/rust-v0.177.3/codex-rs/collaboration-mode-templates/templates), [proactive delegation](https://github.com/openai/codex/blob/rust-v0.177.3/codex-rs/prompts/src/model_messages/multi_agent.rs) | Keep engineering, design, review and reporting guidance. Interpret intent without assuming implementation. Apply persistence to agreed work. Use conversational planning and explicit Pool inputs. |
| OpenCode | [GPT template](https://github.com/anomalyco/opencode/blob/v2.5.1/packages/core/src/plugin/system-prompt/gpt.txt), [tool guidance](https://github.com/anomalyco/opencode/blob/v2.5.1/packages/core/src/session/system-prompt.ts), [Plan](https://github.com/anomalyco/opencode/blob/v2.5.1/packages/core/src/plugin/plan.ts) | Keep in-conversation planning, steering and explicit delegation. Adapt edits, background work and project access to the workbench. |

Keep the source versions, modification notices and accompanying licenses in `public/roles/` in sync with the prompts. Check both built downloads against the application's import path and compare their instructions with the previews. File compatibility alone does not establish how a particular model will behave.

## Application downloads

Platform download links use GitHub's `/releases/latest/download/` URLs with fixed asset names: `Asterism-mac-arm64.dmg`, `Asterism-win-x64.exe`, and `Asterism-linux-x86_64.AppImage`. GitHub resolves these links to the latest stable release; prereleases are not recommended downloads. Before the first stable release with those names is published, these links do not resolve. The site does not display a version number or query release metadata during builds or in visitors' browsers. The releases index remains available for release notes and other builds.

The website workflow builds from `main` when the website, shared brand geometry, or website workflow changes, and supports manual runs. Publishing or promoting an application release does not rebuild the website; existing download links resolve to the latest stable release without redeployment.
