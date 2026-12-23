---
name: widget
description: Build a custom UI mockup or interactive experience inside a reply, such as a calculator, simulator, filterable dashboard, or live layout preview. Use widget when the reader needs custom behavior or a specific visual design. Use markdown-ui for standard cards, tabs, charts, comparisons, and reports. Use HTML files for standalone prototypes.
---

# Inline Widget Preview

Emit a fenced `widget` block directly in your Markdown response to render a self-contained, interactive inline preview inside the conversation:

````markdown
```widget
<div class="space-y-3 py-1">
  ...
</div>
```
````

The block renders once its closing fence completes inside an **offline isolated sandbox** (`sandbox="allow-scripts"`): no external network requests, no external CDNs, and no local file access.

## Choose the presentation

- **Use `markdown-ui`** for built-in layouts and controls such as cards, tabs, charts, and expandable details. A chart showing measured costs needs no custom UI.
- **Use ```` ```widget ````** for a custom inline layout preview or behavior, such as a slider that recalculates the cost and redraws the chart as the reader moves it.
- **Write `.html` files into a linked `Directory`** when creating a standalone, styled, or multi-file software prototype (the built-in HTML file previewer renders disk HTML with zero injected host styles and supports sibling assets and external links).
- Keep normal HTML code examples in ```` ```html ```` fences—never use ```` ```widget ```` when the user wants to read or copy HTML source code.

## Visual style and theming

- **Offline Tailwind v4 is preloaded**: Use standard Tailwind v4 utility classes directly (no `<script>` CDN tag needed). Host base defaults live in `@layer base`, so Tailwind utilities (`text-sm`, `font-semibold`, `text-primary-foreground`, `bg-primary`, etc.) apply normally on `<button>`, `<input>`, and all other elements.
- **Match Asterism's calm desktop aesthetic**: Prefer neutral surfaces (`bg-card`, `bg-card-shell`, `bg-muted`, `border-border`), solid `bg-primary text-primary-foreground` for primary actions, and subtle `bg-secondary text-secondary-foreground` or `border border-border` for secondary controls. Avoid unsolicited marketing gradients, neon brand fills, or oversized boilerplate so widgets generate quickly and feel native to Asterism.
- **Available semantic Tailwind tokens**:
  - Surfaces & borders: `bg-background`, `bg-card`, `bg-card-shell`, `bg-muted`, `bg-secondary`, `bg-selected`, `bg-accent`, `border-border`, `border-input`, `shadow-sheet`, `shadow-lift`
  - Text: `text-foreground`, `text-card-foreground`, `text-muted-foreground`, `text-primary`, `text-primary-foreground`, `text-secondary-foreground`, `text-selected-foreground`
  - Status & charts: `text-success`, `bg-success`, `text-warning`, `bg-warning`, `text-destructive`, `bg-destructive`, `bg-chart-1` through `bg-chart-9` (or `var(--chart-1)` … `var(--chart-9)`)
  - Radii & fonts: `rounded-sm`, `rounded-md`, `rounded-lg`, `rounded-xl`, `font-sans`, `font-mono`
- **Flush inline presentation**: The body has a transparent background, `14px` host typography, and `--foreground` text. Blend directly into the message column instead of wrapping everything in an outer card unless a card is part of the layout being previewed.
- **Light and dark mode**: Always use semantic tokens instead of hardcoded `bg-white` / `bg-slate-900` / `text-black`. Never redefine theme tokens on `:root`.
- **Canvas & SVG theme sync**: Read computed CSS variables via `getComputedStyle(document.documentElement)` (or check `document.documentElement.dataset.mode === "dark"`) and redraw on `window.addEventListener("themechange", draw)` so live theme changes update without resetting widget state.

## Sizing, layout, and runtime constraints

- **Width & responsive breakpoints**: Media queries (`sm:`, `md:`, etc.) measure the **iframe width** (the conversation column width), not the desktop window width. Design single-column first and expand into multi-column grids only when the frame is wide enough.
- **Height**: Inline widgets grow and shrink with their content. Let tall scenes flow with the conversation. Use an explicit height or aspect ratio for a simulation viewport, and add internal scrolling only when the interaction needs it. Sizing content with `vh`, `h-screen`, or `window.innerHeight` can create a resize loop because all three depend on the iframe's own height.
- **Fresh island state**: Expanding an inline widget into an island mounts a new preview instance and does not carry over in-memory JS state from the inline view.
- **No external navigation**: `<a href="https://...">` links do not navigate inside the offline sandbox (only same-widget `#anchor` scrolling works). Use interactive `<button>`, tab, or control handlers for actions instead of dead links.
- Write only body markup plus inline `<style>` and inline `<script>` tags—no `<!doctype>`, external `<script src>`, or external `<link rel="stylesheet">`. Keep scripts concise using vanilla DOM/SVG/Canvas (no `fetch()`).
