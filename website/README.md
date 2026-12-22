# Asterism website

The public landing page, built with Astro as a static site for GitHub Pages. English is served at `/` and Chinese at `/zh/`; localized page copy lives in `src/i18n/content.ts`. Interactive sections own their scene data.

`public/about.md` is an English article that describes Asterism for AI agents. The page's prompt section links to it, and `public/llms.txt` indexes it with the manual and source links. Both locales point to the same English article. Keep its facts consistent with the application and the manual, and update its date line when the content changes.

```sh
npm install
npm run dev      # local preview
npm run build    # type check and write dist/
```

`SITE_URL` and `SITE_BASE` override the deployed origin and path. The defaults target the custom domain at `/`; a project page without a custom domain uses `SITE_BASE=/asterism/`.

The constellation mark is rendered from `packages/ui/src/brand/geometry.ts`, so the site builds from a repository checkout that includes that file.

## Design and motion

The page follows one set of rules: a 12-column grid with dotted column rails, dark and light bands in a fixed order regardless of the system color scheme, ember and star-gold accents, Geist and Geist Mono with Instrument Serif for italic accents (all self-hosted through Fontsource), and mono uppercase labels. Each section then takes the form that fits its content.

Motion uses GSAP (ScrollTrigger and SplitText) with Lenis smooth scrolling, set up once in `src/scripts/motion.ts`. In-page links use native fragment navigation. Sections import `gsap`, `ScrollTrigger` and `reduced` from there so they share one ticker and one scroll source. `[data-reveal]` fades an element in when it enters the viewport; items inside `[data-reveal-group]` reveal together. Band and surface colors stay flat. `trackPointer` in `src/scripts/pointer.ts` writes the pointer position as `--gx`/`--gy` for surfaces that respond to it, such as the role card stages. Every effect has a complete static state under `prefers-reduced-motion`, and pinned or scroll-stepped scenes fall back to their final state on narrow screens.

## Repository activity

The "Built in the open" chart shows daily lines added and removed on `main` and the stable release tags. `npm run dev` and `npm run build` first run `scripts/activity.mjs`, which reads the checkout's Git history and writes `src/data/activity.json`; the file is generated and not committed. Merge commits, lockfiles, binaries, build output and snapshots are excluded. A shallow clone yields a partial chart, so the website workflow checks out the full history and tags.

## Agent role downloads

The homepage and static `/roles/{id}.json` endpoints share the English prompt files and metadata in `src/roles/`. Each role's card quotes an `excerpt` that must appear verbatim in its prompt; the build fails otherwise. The same download serves both locales. The site builds offline from these sources; visitors need no access to the upstream repositories. The JSON contains one editable builtin Agent configuration using the local `default` model role. It has no model credentials, tool installation or enforced planning mode.

| Role | Upstream inputs | Adaptation |
| --- | --- | --- |
| Codex | [GPT-5.5 instructions template](https://github.com/openai/codex/blob/rust-v0.177.3/codex-rs/models-manager/models.json), [Default and Plan](https://github.com/openai/codex/tree/rust-v0.177.3/codex-rs/collaboration-mode-templates/templates), [proactive delegation](https://github.com/openai/codex/blob/rust-v0.177.3/codex-rs/prompts/src/model_messages/multi_agent.rs) | Keep engineering, design, review and reporting guidance. Interpret intent without assuming implementation. Apply persistence to agreed work. Use conversational planning and explicit Pool inputs. |
| OpenCode | [GPT template](https://github.com/anomalyco/opencode/blob/v2.5.1/packages/core/src/plugin/system-prompt/gpt.txt), [tool guidance](https://github.com/anomalyco/opencode/blob/v2.5.1/packages/core/src/session/system-prompt.ts), [Plan](https://github.com/anomalyco/opencode/blob/v2.5.1/packages/core/src/plugin/plan.ts) | Keep in-conversation planning, steering and explicit delegation. Adapt edits, background work and project access to the workbench. |
| Hermes Agent | [Prompt sections](https://github.com/NousResearch/hermes-agent/blob/5562a1fda114d316c6583f0de0c1fb17a3dcf2f8/agent/prompt_builder.py), [assembly](https://github.com/NousResearch/hermes-agent/blob/5562a1fda114d316c6583f0de0c1fb17a3dcf2f8/agent/system_prompt.py), [todo tool](https://github.com/NousResearch/hermes-agent/blob/5562a1fda114d316c6583f0de0c1fb17a3dcf2f8/tools/todo_tool.py) | Apply skill discovery, tool use and verification across models. Express the checklist rules through Steps. Offer reusable methods without assuming writable skills, automatic memory or runtime stop checks. |
| OpenClaw | [Tool workflows](https://github.com/openclaw/openclaw/blob/38c777c6562fa131626fbe0a70eaf51aad97c653/src/agents/system-prompt.ts), [execution policy](https://github.com/openclaw/openclaw/blob/38c777c6562fa131626fbe0a70eaf51aad97c653/src/agents/system-prompt-policy-sections.ts), [bootstrap](https://github.com/openclaw/openclaw/blob/38c777c6562fa131626fbe0a70eaf51aad97c653/docs/reference/templates/BOOTSTRAP.md), [automations](https://github.com/openclaw/openclaw/blob/38c777c6562fa131626fbe0a70eaf51aad97c653/docs/automation/cron-jobs.md) | Put immediate work first, then offer recurring help. Guide connection setup and assemble [messaging routes](../docs/manual/using/resources/messaging.md) and [schedules](../docs/manual/using/resources/schedules.md) in the active session. Importing a role starts no service or external delivery. |

Keep the source versions, modification notices and accompanying licenses in `public/roles/` in sync with the prompts. Check each built download against the application's import path and compare its instructions with the preview. File compatibility alone does not establish how a particular model will behave.

## Application downloads

Platform download links use GitHub's `/releases/latest/download/` URLs with fixed asset names: `Asterism-mac-arm64.dmg`, `Asterism-win-x64.exe`, and `Asterism-linux-x86_64.AppImage`. GitHub resolves these links to the latest stable release; prereleases are not recommended downloads. Before the first stable release with those names is published, these links do not resolve. The site does not display a version number or query release metadata during builds or in visitors' browsers. The releases index remains available for release notes and other builds.

The website workflow builds from `main` when the website, shared brand geometry, or website workflow changes, and supports manual runs. Promoting a prerelease to a stable release then rebuilds the website, so the activity chart and release count include the new tag. Download links resolve to the latest stable release on their own and do not depend on this rebuild.
