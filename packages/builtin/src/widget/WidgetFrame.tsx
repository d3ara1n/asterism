import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useI18n, useRendererApplication } from "@asterism-app/sdk/renderer";
import { Alert, AlertDescription, IconButton, RevealHeight, StatusText, cn } from "@asterism-app/sdk/ui";
import { Maximize2 } from "lucide-react";
import { widgetMessages as messages } from "../messages/widget";
import { loadTailwindRuntime } from "./tailwind-runtime";
import {
  WIDGET_INLINE_MAX_HEIGHT,
  WIDGET_TAILWIND_RUNTIME_KEY,
  cachedWidgetHeight,
  readWidgetTheme,
  rememberWidgetHeight,
  widgetRuntimeStyles,
} from "./theme";
import styles from "./widget.module.css";

/** Matches the compact streaming placeholder height so first expansion animates once from placeholder to final height. */
const PLACEHOLDER_HEIGHT = 44;

export function WidgetFrame({ code, mode, onExpand }: {
  code: string;
  mode: "inline" | "island";
  onExpand?: (origin: HTMLElement | null) => void;
}) {
  const i18n = useI18n();
  const app = useRendererApplication();
  const preview = app.htmlPreview;
  const rawId = useId();
  const frameId = useMemo(() => `widget-${rawId.replace(/[^a-zA-Z0-9_-]/gu, "")}`, [rawId]);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const readyRef = useRef(false);
  const runtimeRef = useRef<string | null>(null);
  const renderedCodeRef = useRef<string | null>(null);
  const codeRef = useRef(code);
  codeRef.current = code;

  // Remounts with a cached height skip entrance expansion so virtual-list scrolling stays static.
  const initialCached = useRef(cachedWidgetHeight(code));
  const [animateHeight, setAnimateHeight] = useState(() => initialCached.current === null);
  const [height, setHeight] = useState<number>(() => initialCached.current ?? PLACEHOLDER_HEIGHT);
  const [settled, setSettled] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  useEffect(() => {
    const cached = cachedWidgetHeight(code);
    if (cached !== null) {
      setHeight(cached);
    }
  }, [code]);

  const sendRender = useMemo(() => () => {
    const targetWindow = iframeRef.current?.contentWindow;
    if (!targetWindow || !readyRef.current || runtimeRef.current === null) return;
    if (renderedCodeRef.current === codeRef.current) return;
    renderedCodeRef.current = codeRef.current;
    const theme = readWidgetTheme();
    targetWindow.postMessage({
      type: "asterism-sandbox:render",
      id: frameId,
      html: codeRef.current,
      mode: theme.mode,
      vars: theme.vars,
      styles: widgetRuntimeStyles(),
      scripts: [runtimeRef.current],
      runtimeKey: WIDGET_TAILWIND_RUNTIME_KEY,
    }, "*");
  }, [frameId]);

  useEffect(() => {
    if (!preview) return;
    let active = true;
    setErrorText(null);
    void loadTailwindRuntime().then(script => {
      if (!active) return;
      runtimeRef.current = script;
      sendRender();
    }).catch(() => {
      if (active) {
        setErrorText(i18n.text(messages.failed));
        setSettled(true);
      }
    });
    return () => { active = false; };
  }, [preview, sendRender, i18n]);

  // Re-render when widget code changes after the frame and runtime are already ready.
  useEffect(() => {
    setErrorText(null);
    sendRender();
  }, [code, sendRender]);

  // Receive ready, resize, and runtime error events from this exact sandboxed iframe only.
  useEffect(() => {
    if (!preview) return;
    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      const data = event.data as Record<string, unknown> | null;
      if (!data || typeof data !== "object" || data.id !== frameId) return;
      if (data.type === "asterism-sandbox:ready") {
        readyRef.current = true;
        renderedCodeRef.current = null;
        sendRender();
      } else if (data.type === "asterism-sandbox:resize" && typeof data.height === "number") {
        const next = rememberWidgetHeight(codeRef.current, data.height);
        setHeight(next);
        setSettled(true);
      } else if (data.type === "asterism-sandbox:error" && typeof data.message === "string") {
        setErrorText(i18n.formatMessage(messages.scriptError, { message: data.message }));
        setSettled(true);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [preview, frameId, sendRender, i18n]);

  // Enable smooth height transitions after initial static mount so interactive height changes inside the widget also glide smoothly.
  useEffect(() => {
    if (settled && !animateHeight) {
      const raf = window.requestAnimationFrame(() => setAnimateHeight(true));
      return () => window.cancelAnimationFrame(raf);
    }
    return undefined;
  }, [settled, animateHeight]);

  // Live theme sync without reloading the widget or losing interactive state.
  useEffect(() => {
    if (!preview) return;
    const syncTheme = () => {
      const targetWindow = iframeRef.current?.contentWindow;
      if (!targetWindow || !readyRef.current) return;
      const theme = readWidgetTheme();
      targetWindow.postMessage({
        type: "asterism-sandbox:theme",
        id: frameId,
        mode: theme.mode,
        vars: theme.vars,
      }, "*");
    };
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-mode", "style", "class"] });
    return () => observer.disconnect();
  }, [preview, frameId]);

  if (!preview) return null;

  const src = `${preview.sandboxUrl}?id=${encodeURIComponent(frameId)}`;
  const iframe = <iframe
    ref={iframeRef}
    src={src}
    title={i18n.text(messages.title)}
    sandbox="allow-scripts"
    className={mode === "island"
      ? styles.islandFrame
      : cn(styles.inlineFrame, settled ? styles.inlineFrameReady : styles.inlineFrameLoading)}
    // Measure at the full inline cap while hidden so a 44px placeholder viewport does not
    // force a temporary vertical scrollbar that changes wrapping width and causes a second resize.
    style={mode === "inline" ? { height: settled ? height : WIDGET_INLINE_MAX_HEIGHT } : undefined}
  />;

  if (mode === "island") {
    return <div className={styles.islandViewport} data-render-pending={!settled ? "" : undefined}>
      {iframe}
      {errorText && <Alert variant="destructive" className={styles.errorNotice}>
        <AlertDescription>{errorText}</AlertDescription>
      </Alert>}
    </div>;
  }

  return <div className={styles.inlineShell} data-render-pending={!settled ? "" : undefined}>
    <RevealHeight height={height} animate={animateHeight}>
      {!settled && initialCached.current === null && (
        <div className={styles.loadingOverlay}>
          <StatusText tone="progress">{i18n.text(messages.rendering)}</StatusText>
        </div>
      )}
      {settled && onExpand && <div className={styles.expandAction}>
        <IconButton size="icon-xs" variant="ghost" label={i18n.text(messages.expand)}
          onClick={event => onExpand(event.currentTarget)}>
          <Maximize2 />
        </IconButton>
      </div>}
      {iframe}
    </RevealHeight>
    {errorText && <Alert variant="destructive" className={styles.errorNotice}>
      <AlertDescription>{errorText}</AlertDescription>
    </Alert>}
  </div>;
}
