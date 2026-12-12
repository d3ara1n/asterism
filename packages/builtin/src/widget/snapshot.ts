import { loadTailwindRuntime } from "./tailwind-runtime.ts";
import { readWidgetTheme, widgetRuntimeStyles, WIDGET_TAILWIND_RUNTIME_KEY } from "./theme.ts";

/** Render a fresh, non-interactive instance at document width. Keep the frame in
 * the viewport so Chromium also paints widgets below the preview's scroll fold. */
export async function renderWidgetSnapshot(container: HTMLElement, sandboxUrl: string, code: string, signal: AbortSignal): Promise<string> {
  const [tailwind, screenshot, capture] = await Promise.all([
    loadTailwindRuntime(),
    import("modern-screenshot/dist/index.js?raw"),
    import("./snapshot-frame.js?raw"),
  ]);
  signal.throwIfAborted();
  const frame = document.createElement("iframe");
  const id = crypto.randomUUID();
  frame.src = `${sandboxUrl}?id=${id}`;
  frame.sandbox.add("allow-scripts");
  frame.inert = true;
  frame.style.cssText = `position:fixed;left:0;top:0;width:${container.clientWidth}px;height:100vh;border:0;opacity:0;pointer-events:none`;
  const { vars } = readWidgetTheme(container);
  const listeners = new AbortController();
  try {
    const url = await new Promise<string>((resolve, reject) => {
      let awaitingLayout = false;
      const options = { signal: listeners.signal };
      signal.addEventListener("abort", () => reject(signal.reason), options);
      window.addEventListener("message", event => {
        if (event.source !== frame.contentWindow || event.data?.id !== id) return;
        const data = event.data;
        switch (data.type) {
          case "asterism-sandbox:ready":
            frame.contentWindow!.postMessage({
              type: "asterism-sandbox:render", id, html: code, mode: "light", vars,
              styles: widgetRuntimeStyles(), scripts: [tailwind, screenshot.default, capture.default],
              runtimeKey: WIDGET_TAILWIND_RUNTIME_KEY,
            }, "*");
            break;
          case "widget:snapshot-installed":
            awaitingLayout = true;
            break;
          case "asterism-sandbox:resize":
            if (!awaitingLayout) return;
            awaitingLayout = false;
            frame.contentWindow!.postMessage({ type: "widget:capture", id }, "*");
            break;
          case "widget:snapshot":
            if (typeof data.url === "string" && data.url.startsWith("data:image/png;base64,")) resolve(data.url);
            else reject(new Error("Invalid widget image."));
            break;
          case "asterism-sandbox:error":
            reject(new Error(data.message));
            break;
        }
      }, options);
      document.body.appendChild(frame);
    });
    const image = new Image();
    image.src = url;
    await image.decode();
    return url;
  } finally {
    listeners.abort();
    frame.remove();
  }
}
