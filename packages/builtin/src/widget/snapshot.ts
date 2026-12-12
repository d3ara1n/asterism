export async function loadSnapshotScripts(): Promise<string[]> {
  const [screenshot, capture] = await Promise.all([
    import("modern-screenshot/dist/index.js?raw"),
    import("./snapshot-frame.js?raw"),
  ]);
  return [screenshot.default, capture.default];
}

const frames = "iframe[data-widget-frame]";

/** Each export samples the mounted frames in parallel. Only the detached document clone receives the images. */
export async function captureWidgets(root: HTMLElement, scale: number, signal: AbortSignal) {
  const scope = new AbortController();
  const lifetime = AbortSignal.any([signal, scope.signal]);
  const images = new Map<string, HTMLImageElement>();
  try {
    await Promise.all([...root.querySelectorAll<HTMLIFrameElement>(frames)].map(async frame => {
      const id = frame.dataset.widgetFrame!;
      images.set(id, await captureFrame(frame, id, scale, lifetime));
    }));
  } finally {
    scope.abort();
  }
  return (clone: Node) => {
    if (!(clone instanceof HTMLElement)) throw new Error("Invalid document clone.");
    for (const frame of clone.querySelectorAll<HTMLIFrameElement>(frames)) {
      const image = images.get(frame.dataset.widgetFrame!);
      if (!image) throw new Error("Missing widget image.");
      image.style.cssText = frame.style.cssText;
      image.style.opacity = "1";
      frame.replaceWith(image);
    }
  };
}

async function captureFrame(frame: HTMLIFrameElement, id: string, scale: number, signal: AbortSignal) {
  signal.throwIfAborted();
  const { port1, port2 } = new MessageChannel();
  try {
    const image = new Image();
    image.src = await new Promise<string>((resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      port1.onmessage = ({ data }) => {
        if (typeof data?.url === "string" && data.url.startsWith("data:image/png;base64,")) resolve(data.url);
        else reject(new Error(data?.error ?? "Invalid widget image."));
      };
      frame.contentWindow!.postMessage({ type: "widget:capture", id, scale }, "*", [port2]);
    });
    await image.decode();
    return image;
  } finally {
    port1.close();
  }
}
