# Web Access isolated HTML preview

## Context

Desktop Asterism exposes `RendererApplicationServices.htmlPreview` (`capabilities.htmlPreview === true`) via the Electron custom protocol `asterism-preview://`, which gives disk HTML previews a dedicated cross-origin token origin (`asterism-preview://dir-<token>`) and inline widgets an isolated offline sandbox frame (`asterism-preview://sandbox/frame.html`).

Web Access currently serves the entire application from a single HTTP origin (`src/main/web-access-server.ts`). Mounting local directory HTML on that same origin with `allow-scripts allow-same-origin` would expose host cookies, storage, and DOM to previewed files, so Web Access intentionally omits `htmlPreview` and lets plugins show an explicit desktop-only notice instead of maintaining fragile degraded fallbacks.

## Future direction

If Web Access later gains a dedicated secondary preview origin (for example, a separate ephemeral HTTP port or subdomain with isolated origin semantics and short-lived scoped directory tokens):

1. Serve scoped read-only directory mounts and the offline sandbox shell from that separate origin with matching CSP headers.
2. Allow Web Access renderer `frame-src` to target only that preview origin.
3. Expose `RendererApplicationServices.htmlPreview` in Web Access once that origin is active—existing plugins (`HtmlViewer`, `WidgetBlock`, and any third-party consumers) will automatically enable previews without plugin-side changes.
4. Optionally expose a direct "Open in browser tab" link for remote HTML files served from the secondary preview server.
