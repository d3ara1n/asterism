import { randomBytes } from "node:crypto";
import { realpath, stat } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { ipcMain, net, protocol, shell, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import { pathWithin } from "@asterism-app/runtime/storage/paths.ts";
import { externalWebUrl } from "@asterism-app/ui/links";
import { resolvePreviewFile } from "./preview-file.ts";
import {
  htmlPreviewDirectoryHostPrefix,
  htmlPreviewMountChannel,
  htmlPreviewMountInputSchema,
  htmlPreviewSandboxHost,
  htmlPreviewSandboxPath,
  htmlPreviewScheme,
  htmlPreviewUnmountChannel,
  htmlPreviewUnmountInputSchema,
} from "@asterism-app/runtime/shared/html-preview.ts";

export type HtmlPreviewResolution =
  | { readonly kind: "sandbox" }
  | { readonly kind: "file"; readonly path: string }
  | { readonly kind: "not-found" };

export type FrameNavigationDecision =
  | { readonly action: "allow" }
  | { readonly action: "deny" }
  | { readonly action: "open-external"; readonly url: string };

/** Strict offline CSP for the isolated widget sandbox frame: no network, no local files, inline styles/scripts only. */
export const sandboxFrameCsp =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";

export const sandboxFrameHeaders: Readonly<Record<string, string>> = {
  "Content-Type": "text/html; charset=utf-8",
  "Content-Security-Policy": sandboxFrameCsp,
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "Cache-Control": "no-store",
};

function encodeUrlPath(relativePath: string): string {
  return relativePath
    .split("/")
    .filter(Boolean)
    .map(segment => encodeURIComponent(segment))
    .join("/");
}

/**
 * Maps short-lived random directory tokens to real local directory roots.
 * Each mounted directory receives a unique `asterism-preview://dir-<token>` origin, isolating
 * disk HTML previews from both the host application origin and sibling mounted directories.
 */
export class HtmlPreviewRegistry {
  private readonly mounts = new Map<string, string>();

  async mount(root: string, entry: string): Promise<{ token: string; url: string }> {
    if (!isAbsolute(root)) throw new Error("An absolute directory root is required.");
    const realRoot = await realpath(root);
    const rootInfo = await stat(realRoot);
    if (!rootInfo.isDirectory()) throw new Error("The preview root must be a directory.");

    const normalizedEntry = entry.replaceAll("\\", "/").replace(/^\/+/u, "");
    const resolvedEntry = resolve(realRoot, normalizedEntry);
    const relativeEntry = pathWithin(realRoot, resolvedEntry);
    if (!relativeEntry || relativeEntry === ".") throw new Error("The preview entry must stay within the mounted directory.");

    const token = randomBytes(16).toString("hex");
    this.mounts.set(token, realRoot);
    const encoded = encodeUrlPath(relativeEntry.replaceAll("\\", "/"));
    return {
      token,
      url: `${htmlPreviewScheme}://${htmlPreviewDirectoryHostPrefix}${token}/${encoded}`,
    };
  }

  unmount(token: string): void {
    this.mounts.delete(token);
  }

  clear(): void {
    this.mounts.clear();
  }

  get size(): number {
    return this.mounts.size;
  }

  async resolveUrl(rawUrl: string): Promise<HtmlPreviewResolution> {
    let url: URL;
    try {
      url = new URL(rawUrl);
    } catch {
      return { kind: "not-found" };
    }
    if (url.protocol !== `${htmlPreviewScheme}:`) return { kind: "not-found" };
    if (url.hostname === htmlPreviewSandboxHost) {
      return url.pathname === htmlPreviewSandboxPath ? { kind: "sandbox" } : { kind: "not-found" };
    }
    if (!url.hostname.startsWith(htmlPreviewDirectoryHostPrefix)) return { kind: "not-found" };
    const token = url.hostname.slice(htmlPreviewDirectoryHostPrefix.length);
    const root = this.mounts.get(token);
    if (!root) return { kind: "not-found" };

    let decodedPath: string;
    try {
      decodedPath = decodeURIComponent(url.pathname);
    } catch {
      return { kind: "not-found" };
    }
    if (decodedPath.includes("\0")) return { kind: "not-found" };
    const segments = decodedPath.split("/");
    if (segments.some(segment => segment === "..")) return { kind: "not-found" };
    const target = resolve(root, `.${decodedPath.startsWith("/") ? decodedPath : `/${decodedPath}`}`);
    const inside = pathWithin(root, target);
    if (!inside || inside.includes(":")) return { kind: "not-found" };
    const file = await resolvePreviewFile(root, target).catch(() => null);
    return file ? { kind: "file", path: file.path } : { kind: "not-found" };
  }
}

/**
 * Decide whether a subframe inside the desktop renderer window may navigate to `targetUrl`.
 * - Offline sandbox frames (`asterism-preview://sandbox/...`) may never navigate away.
 * - Mounted directory preview frames may navigate within their own `asterism-preview://dir-<token>` origin;
 *   external `http:`/`https:` links open in the system browser instead of taking over the preview island.
 */
export function decideSubframeNavigation(currentUrl: string, targetUrl: string): FrameNavigationDecision {
  let target: URL;
  try {
    target = new URL(targetUrl);
  } catch {
    return { action: "deny" };
  }

  // Never allow subframes to navigate into the host plugin scheme or raw local files.
  if (target.protocol === "asterism-plugin:" || target.protocol === "file:") {
    return { action: "deny" };
  }

  // Initial load of a newly created iframe (frame URL is empty or about:blank).
  if (!currentUrl || currentUrl === "about:blank") {
    return { action: "allow" };
  }

  let current: URL;
  try {
    current = new URL(currentUrl);
  } catch {
    return { action: "deny" };
  }

  if (target.protocol === `${htmlPreviewScheme}:`) {
    if (current.protocol !== `${htmlPreviewScheme}:`) return { action: "allow" };
    const samePreviewHost = target.hostname === current.hostname && target.port === current.port;
    // Sandbox frame cannot navigate anywhere else (not even to another preview origin).
    if (current.hostname === htmlPreviewSandboxHost) {
      return samePreviewHost && target.pathname === htmlPreviewSandboxPath
        ? { action: "allow" }
        : { action: "deny" };
    }
    // Mounted directory preview may navigate only within its own mount origin.
    return samePreviewHost ? { action: "allow" } : { action: "deny" };
  }

  if (current.protocol === `${htmlPreviewScheme}:`) {
    if (current.hostname === htmlPreviewSandboxHost) return { action: "deny" };
    const external = externalWebUrl(targetUrl);
    if (external) return { action: "open-external", url: external };
    return { action: "deny" };
  }

  return { action: "allow" };
}

/**
 * Blank, host-agnostic offline HTML shell rendered inside `sandbox="allow-scripts"` iframes.
 * Receives HTML, styles, optional runtime scripts (e.g. plugin-bundled Tailwind), and live theme
 * tokens over `postMessage`, then reports content height and uncaught runtime errors back to parent.
 */
export function sandboxFrameHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <style id="asterism-sandbox-reset">
    html, body {
      margin: 0;
      padding: 0;
      background: transparent;
      overflow-x: hidden;
    }
    #asterism-sandbox-root {
      display: flow-root;
      min-width: 0;
      width: 100%;
      box-sizing: border-box;
    }
  </style>
</head>
<body>
  <div id="asterism-sandbox-root"></div>
  <script>
    (() => {
      const frameId = new URLSearchParams(window.location.search).get("id") || "";
      const root = document.getElementById("asterism-sandbox-root");
      let runtimeLoadedKey = "";
      let lastMeasurement = null;
      let measureRaf = 0;
      // The empty shell has no content height to report before the first render.
      let holdInitialMeasure = true;
      let releaseTimer = 0;
      let headObserver = null;

      function post(message) {
        try {
          window.parent.postMessage({ ...message, id: frameId }, "*");
        } catch {
          // Parent detached during teardown.
        }
      }

      function reportError(detail) {
        const message = detail instanceof Error
          ? (detail.message || String(detail))
          : typeof detail === "string"
            ? detail
            : "Widget script error.";
        post({ type: "asterism-sandbox:error", message });
      }

      function reportHeight() {
        measureRaf = 0;
        if (!root || holdInitialMeasure) return;
        const rect = root.getBoundingClientRect();
        const height = Math.ceil(Math.max(rect.height, root.scrollHeight));
        const viewportHeight = window.innerHeight;
        const viewportWidth = window.innerWidth;
        const previous = lastMeasurement;
        lastMeasurement = { height, viewportHeight, viewportWidth };
        if (height === previous?.height) return;

        // If growing the frame to the requested height didn't reduce overflow
        // (e.g. 100vh plus a toolbar), let it scroll instead of feeding the
        // growth back to the parent. Independent content changes still resize.
        if (previous && viewportWidth === previous.viewportWidth
            && viewportHeight === previous.height && viewportHeight > previous.viewportHeight
            && height - viewportHeight >= previous.height - previous.viewportHeight) return;
        post({ type: "asterism-sandbox:resize", height });
      }

      function scheduleMeasure() {
        if (holdInitialMeasure) return;
        if (!measureRaf) measureRaf = window.requestAnimationFrame(reportHeight);
      }

      function releaseInitialMeasure() {
        if (!holdInitialMeasure) return;
        holdInitialMeasure = false;
        if (releaseTimer) {
          clearTimeout(releaseTimer);
          releaseTimer = 0;
        }
        if (headObserver) {
          headObserver.disconnect();
          headObserver = null;
        }
        // Offscreen sandbox frames can have animation frames suspended. The
        // parent needs their initial layout even if they never scroll into view.
        reportHeight();
      }

      function scheduleReleaseAfterSettle() {
        if (!holdInitialMeasure) return;
        if (releaseTimer) clearTimeout(releaseTimer);
        releaseTimer = window.setTimeout(releaseInitialMeasure, 40);
      }

      function waitForRuntimeStylesBeforeMeasure(hasRuntimeScripts) {
        if (releaseTimer) {
          clearTimeout(releaseTimer);
          releaseTimer = 0;
        }
        if (headObserver) {
          headObserver.disconnect();
          headObserver = null;
        }
        if (!hasRuntimeScripts) {
          holdInitialMeasure = false;
          scheduleMeasure();
          return;
        }
        // Hold the first height report until async runtime styles (e.g. Tailwind browser compiler)
        // commit to <head> and settle, avoiding an unstyled-height jump followed by a styled-height jump.
        holdInitialMeasure = true;
        const isGeneratedStyle = node =>
          node.nodeType === Node.ELEMENT_NODE
          && node.tagName === "STYLE"
          && node.id !== "asterism-sandbox-reset"
          && !node.hasAttribute("data-asterism-runtime-style")
          && !node.hasAttribute("data-asterism-content");

        headObserver = new MutationObserver(mutations => {
          for (const mutation of mutations) {
            if (mutation.type === "characterData") {
              const parent = mutation.target.parentNode;
              if (parent && isGeneratedStyle(parent) && parent.textContent && parent.textContent.trim()) {
                scheduleReleaseAfterSettle();
                return;
              }
            }
            for (const added of mutation.addedNodes) {
              if (isGeneratedStyle(added) && added.textContent && added.textContent.trim()) {
                scheduleReleaseAfterSettle();
                return;
              }
            }
            if (mutation.target && isGeneratedStyle(mutation.target) && mutation.target.textContent && mutation.target.textContent.trim()) {
              scheduleReleaseAfterSettle();
              return;
            }
          }
        });
        headObserver.observe(document.head, { childList: true, subtree: true, characterData: true });
        releaseTimer = window.setTimeout(releaseInitialMeasure, 200);
      }

      function applyTheme(mode, vars, emitEvent) {
        const resolvedMode = mode === "dark" ? "dark" : "light";
        document.documentElement.dataset.mode = resolvedMode;
        document.documentElement.classList.toggle("dark", resolvedMode === "dark");
        document.documentElement.classList.toggle("light", resolvedMode !== "dark");
        document.documentElement.style.colorScheme = resolvedMode;
        if (vars && typeof vars === "object") {
          for (const [key, value] of Object.entries(vars)) {
            if (key.startsWith("--") && typeof value === "string") {
              document.documentElement.style.setProperty(key, value);
            }
          }
        }
        if (emitEvent) {
          window.dispatchEvent(new CustomEvent("themechange", { detail: { mode: resolvedMode } }));
        }
        scheduleMeasure();
      }

      function syncRuntimeStyles(cssList) {
        for (const el of Array.from(document.head.querySelectorAll("[data-asterism-runtime-style]"))) {
          el.remove();
        }
        if (!Array.isArray(cssList)) return;
        for (const entry of cssList) {
          if (!entry || typeof entry.css !== "string") continue;
          const style = document.createElement("style");
          style.setAttribute("data-asterism-runtime-style", "1");
          if (typeof entry.type === "string" && entry.type) style.type = entry.type;
          style.textContent = entry.css;
          document.head.appendChild(style);
        }
      }

      function ensureRuntimeScripts(scripts, key) {
        if (!Array.isArray(scripts) || scripts.length === 0) return;
        const nextKey = typeof key === "string" && key ? key : String(scripts.length);
        if (runtimeLoadedKey === nextKey) return;
        runtimeLoadedKey = nextKey;
        for (const code of scripts) {
          if (typeof code !== "string" || !code) continue;
          const script = document.createElement("script");
          script.setAttribute("data-asterism-runtime-script", "1");
          script.textContent = code;
          document.head.appendChild(script);
        }
      }

      function renderHtml(html, hasRuntimeScripts) {
        if (!root) return;
        for (const el of Array.from(document.head.querySelectorAll("[data-asterism-content]"))) {
          el.remove();
        }
        root.replaceChildren();
        lastMeasurement = null;
        waitForRuntimeStylesBeforeMeasure(hasRuntimeScripts);

        const parsed = new DOMParser().parseFromString(String(html || ""), "text/html");
        const scripts = [];

        for (const node of Array.from(parsed.head.childNodes)) {
          if (node.nodeType !== Node.ELEMENT_NODE) continue;
          const el = node;
          const tag = el.tagName.toLowerCase();
          if (tag === "style") {
            const style = document.createElement("style");
            style.setAttribute("data-asterism-content", "1");
            if (el.getAttribute("type")) style.type = el.getAttribute("type");
            style.textContent = el.textContent || "";
            document.head.appendChild(style);
          } else if (tag === "script" && !el.hasAttribute("src")) {
            scripts.push({ type: el.getAttribute("type") || "", text: el.textContent || "" });
          }
        }

        function cloneNodeWithoutScripts(node) {
          if (node.nodeType === Node.ELEMENT_NODE && node.tagName.toLowerCase() === "script") {
            if (!node.hasAttribute("src")) {
              scripts.push({ type: node.getAttribute("type") || "", text: node.textContent || "" });
            }
            return null;
          }
          const copy = node.cloneNode(false);
          for (const child of Array.from(node.childNodes)) {
            const clonedChild = cloneNodeWithoutScripts(child);
            if (clonedChild) copy.appendChild(clonedChild);
          }
          return copy;
        }

        const fragment = document.createDocumentFragment();
        for (const child of Array.from(parsed.body.childNodes)) {
          const cloned = cloneNodeWithoutScripts(child);
          if (cloned) fragment.appendChild(cloned);
        }
        root.appendChild(fragment);

        for (const item of scripts) {
          if (!item.text.trim()) continue;
          const script = document.createElement("script");
          script.setAttribute("data-asterism-content", "1");
          if (item.type) script.type = item.type;
          script.textContent = item.text;
          root.appendChild(script);
        }

        if (!hasRuntimeScripts) {
          scheduleMeasure();
        }
      }

      document.addEventListener("click", event => {
        const target = event.target instanceof Element ? event.target.closest("a[href]") : null;
        if (!target) return;
        const href = target.getAttribute("href") || "";
        if (href.startsWith("#") && href.length > 1) {
          const anchor = document.getElementById(href.slice(1));
          if (anchor) anchor.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
        event.preventDefault();
      });

      window.addEventListener("error", event => {
        const msg = typeof event.message === "string" ? event.message : "";
        if (msg.startsWith("ResizeObserver loop")) return;
        reportError(event.error || msg || "Runtime error.");
      });
      window.addEventListener("unhandledrejection", event => {
        reportError(event.reason || "Unhandled promise rejection.");
      });

      // Track the new viewport even if the root kept its intrinsic size.
      window.addEventListener("resize", scheduleMeasure);
      if (root && typeof ResizeObserver !== "undefined") {
        new ResizeObserver(scheduleMeasure).observe(root);
      }
      if (root && typeof MutationObserver !== "undefined") {
        new MutationObserver(scheduleMeasure).observe(root, { childList: true, subtree: true, attributes: true });
      }

      window.addEventListener("message", event => {
        if (event.source !== window.parent) return;
        const data = event.data;
        if (!data || typeof data !== "object" || data.id !== frameId) return;
        if (data.type === "asterism-sandbox:theme") {
          applyTheme(data.mode, data.vars, true);
        } else if (data.type === "asterism-sandbox:render") {
          const hasRuntimeScripts = Array.isArray(data.scripts) && data.scripts.length > 0;
          applyTheme(data.mode, data.vars, false);
          syncRuntimeStyles(data.styles);
          renderHtml(data.html, hasRuntimeScripts);
          ensureRuntimeScripts(data.scripts, data.runtimeKey);
        }
      });

      post({ type: "asterism-sandbox:ready" });
    })();
  </script>
</body>
</html>`;
}

/** Register the Electron `asterism-preview://` protocol handler backed by the given mount registry. */
export function serveHtmlPreviewProtocol(registry: HtmlPreviewRegistry): void {
  protocol.handle(htmlPreviewScheme, async request => {
    const resolved = await registry.resolveUrl(request.url);
    if (resolved.kind === "sandbox") {
      return new Response(sandboxFrameHtml(), { status: 200, headers: sandboxFrameHeaders });
    }
    if (resolved.kind === "not-found") {
      return new Response("Not found", { status: 404 });
    }

    try {
      const response = await net.fetch(pathToFileURL(resolved.path).href);
      const headers = new Headers(response.headers);
      headers.set("Cache-Control", "no-store");
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    } catch {
      return new Response("Not found", { status: 404 });
    }
  });
}

/** Bind main-process IPC handlers and subframe navigation guards for HTML previews on one desktop window. */
export function serveHtmlPreviewWindow(
  window: BrowserWindow,
  registry: HtmlPreviewRegistry,
  trusted: (event: IpcMainInvokeEvent) => boolean,
): () => void {
  ipcMain.removeHandler(htmlPreviewMountChannel);
  ipcMain.removeHandler(htmlPreviewUnmountChannel);

  ipcMain.handle(htmlPreviewMountChannel, async (event, raw: unknown) => {
    if (!trusted(event)) throw new Error("Untrusted application frame.");
    const parsed = htmlPreviewMountInputSchema.parse(raw);
    return registry.mount(parsed.root, parsed.entry);
  });

  ipcMain.handle(htmlPreviewUnmountChannel, (event, raw: unknown) => {
    if (!trusted(event)) throw new Error("Untrusted application frame.");
    const parsed = htmlPreviewUnmountInputSchema.parse(raw);
    registry.unmount(parsed.token);
  });

  const handleFrameNavigate = (details: Electron.Event<Electron.WebContentsWillFrameNavigateEventParams>) => {
    if (details.isMainFrame) return;
    const currentUrl = details.frame?.url ?? "";
    const decision = decideSubframeNavigation(currentUrl, details.url);
    if (decision.action === "allow") return;
    details.preventDefault();
    if (decision.action === "open-external") {
      void shell.openExternal(decision.url).catch(() => console.error("External preview link could not be opened."));
    }
  };

  window.webContents.on("will-frame-navigate", handleFrameNavigate);

  return () => {
    ipcMain.removeHandler(htmlPreviewMountChannel);
    ipcMain.removeHandler(htmlPreviewUnmountChannel);
    if (!window.isDestroyed()) {
      window.webContents.removeListener("will-frame-navigate", handleFrameNavigate);
    }
    registry.clear();
  };
}
