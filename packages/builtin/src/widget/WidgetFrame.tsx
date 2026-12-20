import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useI18n, useRendererApplication } from "@asterism-app/sdk/renderer";
import { IconButton, StatusText, cn } from "@asterism-app/sdk/ui";
import { Maximize2 } from "lucide-react";
import { widgetMessages as messages } from "../messages/widget";
import { loadTailwindRuntime } from "./tailwind-runtime";
import { loadSnapshotScripts } from "./snapshot";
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
  mode: "inline" | "island" | "document";
  onExpand?: (origin: HTMLElement | null) => void;
}) {
  const i18n = useI18n();
  const app = useRendererApplication();
  const preview = app.htmlPreview;
  const inDocument = mode === "document";
  const rawId = useId();
  const frameId = useMemo(() => `widget-${rawId.replace(/[^a-zA-Z0-9_-]/gu, "")}`, [rawId]);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const readyRef = useRef(false);
  const runtimeRef = useRef<string[] | null>(null);
  const renderedCodeRef = useRef<string | null>(null);
  const codeRef = useRef(code);
  codeRef.current = code;
  const i18nRef = useRef(i18n);
  i18nRef.current = i18n;

  // Reopening a card or reloading a history chunk should not replay the widget's initial expansion.
  const initialCached = useRef(inDocument ? null : cachedWidgetHeight(code));
  const [animateHeight, setAnimateHeight] = useState(() => initialCached.current === null);
  const [height, setHeight] = useState<number>(() => initialCached.current ?? PLACEHOLDER_HEIGHT);
  const [settled, setSettled] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const sendRender = useMemo(() => () => {
    const targetWindow = iframeRef.current?.contentWindow;
    if (!targetWindow || !readyRef.current || runtimeRef.current === null) return;
    if (renderedCodeRef.current === codeRef.current) return;
    renderedCodeRef.current = codeRef.current;
    const theme = readWidgetTheme(inDocument ? iframeRef.current! : undefined);
    targetWindow.postMessage({
      type: "asterism-sandbox:render",
      id: frameId,
      html: codeRef.current,
      mode: theme.mode,
      vars: theme.vars,
      styles: widgetRuntimeStyles(),
      scripts: runtimeRef.current,
      runtimeKey: WIDGET_TAILWIND_RUNTIME_KEY,
    }, "*");
  }, [frameId, inDocument]);

  useEffect(() => {
    if (!preview) return;
    let active = true;
    setErrorText(null);
    void Promise.all([loadTailwindRuntime(), inDocument ? loadSnapshotScripts() : []]).then(([tailwind, scripts]) => {
      if (!active) return;
      runtimeRef.current = [tailwind, ...scripts];
      sendRender();
    }).catch(() => {
      if (active) {
        setErrorText(i18nRef.current.text(messages.failed));
        setSettled(true);
      }
    });
    return () => { active = false; };
  }, [preview, sendRender, inDocument]);

  // Re-render when widget code changes after the frame and runtime are already ready.
  useEffect(() => {
    setErrorText(null);
    sendRender();
  }, [code, sendRender]);

  // Receive ready, resize, and runtime error events from this exact sandboxed iframe only.
  useLayoutEffect(() => {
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
        // A document uses the entire widget and never seeds the conversation's height cache.
        const next = inDocument ? data.height : rememberWidgetHeight(codeRef.current, data.height);
        setHeight(next);
        setSettled(true);
      } else if (data.type === "asterism-sandbox:error" && typeof data.message === "string") {
        setErrorText(i18nRef.current.formatMessage(messages.scriptError, { message: data.message }));
        setSettled(true);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [preview, frameId, sendRender, inDocument]);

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
    if (!preview || inDocument) return;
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
  }, [preview, frameId, inDocument]);

  if (!preview) return null;

  const src = `${preview.sandboxUrl}?id=${encodeURIComponent(frameId)}`;
  const iframe = <iframe
    ref={iframeRef}
    src={src}
    title={i18n.text(messages.title)}
    sandbox="allow-scripts"
    data-widget-frame={inDocument ? frameId : undefined}
    className={mode === "island"
      ? styles.islandFrame
      : cn(styles.inlineFrame, settled ? styles.inlineFrameReady : styles.inlineFrameLoading)}
    // Measure at the full inline cap while hidden so a 44px placeholder viewport does not
    // force a temporary vertical scrollbar that changes wrapping width and causes a second resize.
    style={mode !== "island" ? { height: settled ? height : WIDGET_INLINE_MAX_HEIGHT } : undefined}
  />;

  if (inDocument) {
    return <div className={styles.inlineShell} data-render-pending={!settled ? "" : undefined}>
      {errorText ? <StatusText tone="error">{errorText}</StatusText> : <>
        {!settled && <StatusText tone="progress">{i18n.text(messages.rendering)}</StatusText>}
        {iframe}
      </>}
    </div>;
  }

  // Errors sit in the footer as colored status text, beside the expand action, so the preview stays flush.
  const error = errorText && <StatusText tone="error" className={styles.errorText}>{errorText}</StatusText>;
  if (mode === "island") {
    return <div className={styles.islandViewport} data-render-pending={!settled ? "" : undefined}>
      {iframe}
      {error && <div className={styles.footer}>{error}</div>}
    </div>;
  }

  return <div className={cn(styles.inlineShell, onExpand && styles.inlineShellExpandable)} data-render-pending={!settled ? "" : undefined}>
    <div className={cn(styles.inlineViewport, animateHeight && styles.animateHeight)} style={{ height }}>
      {!settled && initialCached.current === null && (
        <div className={styles.loadingOverlay}>
          <StatusText tone="progress">{i18n.text(messages.rendering)}</StatusText>
        </div>
      )}
      {iframe}
    </div>
    {(onExpand || error) && <div className={styles.footer}>
      {error}
      {onExpand && <div className={styles.expandAction}>
        {settled && <IconButton size="icon-xs" variant="ghost" label={i18n.text(messages.expand)}
          onClick={event => onExpand(event.currentTarget)}>
          <Maximize2 />
        </IconButton>}
      </div>}
    </div>}
  </div>;
}
