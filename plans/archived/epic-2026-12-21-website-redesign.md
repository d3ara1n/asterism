# Website Redesign: a landing page people enjoy reading

Filed on 2026-12-21. Archived at the user’s request.

## Need

The current landing page is hard to read. It uses a cool gray palette with no accent color, light headline weights and gray body text, so nothing on the page stands out. All nine sections use the same template: a centered title, a gray paragraph, then content. The page reads like a series of identical slides, and the strongest material (the live demo and the paradigm scenes) is lost in it.

A visitor should understand within a minute what Asterism is, why visible links matter, and what they can build with it. They should also enjoy scrolling, and want to try it.

## Direction

We borrow the design language of [ampcode.com](https://ampcode.com). We don't copy its layouts. Amp shares a few strict rules across the whole page and then gives every section its own form, chosen for what that section has to prove. We do the same with our own content: the live demo, link visibility, composable paradigms, branching history, agent roles and an open development history.

Visual impact and a clear flow of content come first. Motion is welcome where it explains something or gives a section its character.

### Shared rules

- **Grid.** A 12-column grid with visible dotted column lines. Section titles sit in the left columns with a short vertical rule; content occupies the remaining columns. Full-width moments are rare and deliberate.
- **Bands.** Dark and light bands alternate in a fixed rhythm independent of the system color scheme. Panels may cross a band boundary to tie two sections together.
- **Color.** Warm paper and near-black neutrals with one brand accent. The accent marks primary actions, state, links and highlights only. Body text keeps high contrast; gray is reserved for secondary information.
- **Type.** Open-source fonts only: Geist for display and body, Geist Mono for labels, numbers and code, with Instrument Serif as an optional accent for quotations. Chinese falls back to PingFang SC or Noto Sans SC. Headlines use a fluid scale up to very large sizes; small labels use uppercase mono.
- **Brand motif.** Dark bands carry a sparse star field. At chosen moments stars connect into a constellation, echoing the product name and the mark.
- **Motion.** Scroll-linked scenes, pinned sections and morphs where they explain something. Every effect respects `prefers-reduced-motion` with a complete static fallback.

### Page flow

Each section answers one question with its own form.

1. **Hero: what is it?** (dark) The existing interactive demo becomes the hero visual: the app window on a star field, with the four chapters (Workbench, Links, Handoffs, History) as a progress rail under it, like a player timeline. On scroll the window settles from a slight tilt to face-on. The left column holds the headline, Download (platform detected) and View source, and a mono `RELEASE //` line linking to the latest release.
2. **Everything is an object: what can I put on the canvas?** (white panel crossing from dark into light) A bento panel with cells of varied size, one per resource, each with a small live illustration: Directory file tree, Terminal typing, Note, Subagent Pool tasks, Todo List checking off, Mesh pulse, Web results arriving, MCP tools, Chat messages, Schedules ticking, Project Board, Manual. The last cell is Plugin, drawn exactly like the built-in cells, because it uses the same public SDK.
3. **Linked means visible: why does it differ?** (light, pinned) A context lens. On the left a small canvas where the visitor connects and disconnects resources from an agent. On the right the agent's context and tool list update live. This section is unique to Asterism and gets the most care.
4. **One canvas, many paradigms: what can I build?** (dark) A sticky stage holds one set of objects. As each paradigm's story scrolls past on the left, the same nodes move, retitle and relink into Fan-out, Supervisor loop, Router–Worker, Peer & Blackboard and Event-driven, and a short log replays what the arrangement does. Each story states the need, who sees what (hovering a row traces it on the stage), why it works, and its reference. Wake links are drawn apart from visibility links. This replaces the five-tab carousel and its static scenes.
5. **History branches: what if I change my mind?** (light) A conversation tree that draws itself on scroll: two trunk turns, a first branch, then a fork and a second branch beside it, with the first kept in place and dimmed. Branch buttons switch the current path. A Note beside the tree changes with the branch while a Directory keeps its current state, matching which resources follow history.
6. **Built in the open: is it alive?** (white) Four counted figures (commits, days of history, stable releases, license) above a daily chart of lines added above an axis and removed below it, with releases marked and a per-day readout on hover, generated from the repository history. This stands in for testimonials we do not have, using facts.
7. **How we build: what do we believe?** (dark) Manifesto lines in the form "No X. → Because Y.", taken from the product principles, each lighting up as it crosses the reading line. One full-width sentence, "We provide the primitives. You define the workflow.", closes the band.
8. **Agent roles: how do I start working my way?** (light) Four calling cards that share a skeleton but each have their own character. Hover tilts a card; the flip side shows the role in full, a verbatim line from its prompt, upstream source, license, the download and the full prompt in a dialog. Artwork is our own; upstream logos are not used.
9. **Ask an AI agent.** (light) A composer-style prompt card whose text types itself out, with a copy action, keeping the current three prompts.
10. **Close.** (dark) Two columns: Download on the left, Build a plugin on the right. The footer ends with an oversized constellation mark whose stars connect as it enters.

### Draft copy

English leads; Chinese is written alongside, not translated word for word. Facts must match the application and the manual.

| Section | English | 中文 |
| --- | --- | --- |
| Hero | A desktop environment for you and your agents. | 你和智能体共用的桌面工作环境。 |
| Objects | Everything is an object. Put it on the canvas, link it to the agents that need it. | 一切皆对象。放上画布，连给需要它的智能体。 |
| Links | Linked means visible. Nothing else enters the context. | 连上才看得见。别的东西进不了上下文。 |
| Paradigms | One canvas, many paradigms. | 一张画布，多种协作方式。 |
| History | Branch from any turn. The old path stays. | 从任意一轮分支，旧路径原样保留。 |
| Open | Built in the open. | 公开开发。 |
| Roles | Bring a familiar way of working to your model. | 把熟悉的工作方式带给你的模型。 |
| Close | Start with one agent. | 从一个智能体开始。 |

Manifesto lines, from [product purpose](../../docs/development/product.md) and the engineering principles:

| No… | Because… |
| --- | --- |
| No rigid modes. | Guardrails for yesterday's models become friction for tomorrow's. |
| No per-model forks. | A working environment should outlast any one model. |
| No hidden context. | What an agent can use is what you linked, and nothing else. |
| No account. | Your sessions, history and settings stay on your machine. |
| No private privileges. | The built-in paradigm is a plugin, on the same SDK as yours. |

Agent role cards:

| Role | Character | Card motif |
| --- | --- | --- |
| Codex | Explores first, decides together, verifies, delegates independent questions. | Terminal: mono type, blinking cursor, engineering tone. |
| OpenCode | Plans in the conversation and steers as work unfolds. | Editor panel with a short plan checklist and a steering edit. |
| Hermes Agent | Works through a batch with skills and checks each result. | Printed serif "messenger" card with an index and a wax seal. |
| OpenClaw | Watches chats and runs regular checks. | Playful gradient with chat bubbles and schedule chips. |

## Decisions

- **Scope.** Full rebuild of `website/`: layout, components and `src/i18n/content.ts`. `/roles/{id}.json`, `public/about.md`, `llms.txt` and download links keep their current contracts.
- **Fonts.** Geist, Geist Mono and Instrument Serif through Fontsource, replacing Mona Sans.
- **Motion.** GSAP with ScrollTrigger and Flip for pinned scenes, morphs and path drawing; Lenis for smooth scrolling. GSAP is free for commercial use but not OSI-licensed; Motion (MIT) is the fallback if that matters, at the cost of hand-built morphs.
- **Color scheme.** Fixed band rhythm; the page no longer follows the system light or dark setting.
- **Accent.** Ember (#a34f0c) on light bands and star gold (#f4c869) on dark bands, accepted in review of the first stage.
- **Repository chart data.** Generate daily additions, deletions and stable tags from the checkout during development and builds. The [website workflow](../../website/README.md#repository-activity) uses full Git history, including after stable release promotion.
- **Retired sections.** The separate Resources grid, Plugins diagram and Principles list are absorbed: resources into the Objects panel, the plugin boundary into the Objects plugin row, the manifesto and Build a plugin, and the principles into the manifesto and the Download note.

## Stages

Each stage ends with review in the browser.

1. Shared rules (tokens, fonts, grid, bands, section heading, star field) and the hero.
2. Objects panel and the Links lens.
3. Paradigms morph and History.
4. Built in the open, manifesto, role cards, Ask an AI agent, close and footer, then the Chinese page and reduced-motion pass.

## Open questions

- Whether we have real user feedback worth quoting. Until then the page uses facts only.

Resolved during implementation: the Links lens opens on its linked state and stays clickable on touch screens and narrow widths, without the pinned sequence; the hero Demo stays self-playing and only its tilt is scroll-linked.

## Related plans

- [ ] [Website Recipes](../todo-2026-12-02-website-recipes.md): a separate future section; its publication gate is unchanged by this redesign.
