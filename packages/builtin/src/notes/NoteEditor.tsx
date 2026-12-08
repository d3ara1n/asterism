import { useEffect, useRef, useState } from "react";
import { useI18n, useRendererCalls, type RendererReceipt } from "@asterism-app/sdk/renderer";
import type { ResourceRef } from "@asterism-app/sdk/contracts";
import { CircleAlert, TriangleAlert } from "lucide-react";
import { Button } from "@asterism-app/ui/ui/button";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { EditorIsland, type EditorIslandHandle } from "../editor/EditorIsland";
import { parseEditorText, serializeEditorText, type TextFormat } from "../editor/text-format";
import { editorMessages as messages } from "../messages/editor";
import { ReadNoteText } from "./contract";
import { hasLiveNoteObserver, reconcileExternalNote, subscribeNoteObserver } from "./editor-sync";

const FALLBACK_SYNC_DEBOUNCE_MS = 150;

export default function NoteEditor({ resource, title, text, save, subscribe }: {
  resource: ResourceRef;
  title: string;
  text: string;
  save(text: string): Promise<RendererReceipt>;
  subscribe(listener: () => void): () => void;
}) {
  const i18n = useI18n();
  const calls = useRendererCalls();
  const [initial] = useState(() => parseEditorText(text));
  const [currentTitle, setCurrentTitle] = useState(title);
  const [savedText, setSavedText] = useState(text);
  const [externalBannerText, setExternalBannerText] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  const editorRef = useRef<EditorIslandHandle>(null);
  const bufferRef = useRef(initial.content);
  const formatRef = useRef<TextFormat>(initial.format);
  const savedTextRef = useRef(text);
  const pendingSaveRef = useRef<string | null>(null);
  const externalBannerRef = useRef<string | null>(null);
  const dismissedExternalRef = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    let controller: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const clearTimer = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const sync = () => {
      clearTimer();
      controller?.abort();
      const next = new AbortController();
      controller = next;
      void calls.invoke(ReadNoteText, {}, { object: resource, signal: next.signal }).then(
        latest => {
          if (!active || next.signal.aborted) return;
          setCurrentTitle(latest.title);
          setUnavailable(false);
          const result = reconcileExternalNote({
            savedText: savedTextRef.current,
            bufferText: bufferRef.current,
            format: formatRef.current,
            pendingSaveText: pendingSaveRef.current,
            dismissedExternalText: dismissedExternalRef.current,
            externalBannerText: externalBannerRef.current,
          }, latest.text);
          if (result.action === "auto_sync") {
            savedTextRef.current = result.savedText;
            formatRef.current = result.format;
            bufferRef.current = result.bufferText;
            externalBannerRef.current = null;
            dismissedExternalRef.current = null;
            setSavedText(result.savedText);
            setExternalBannerText(null);
            editorRef.current?.replaceText(result.bufferText, { addToHistory: false });
          } else if (result.action === "conflict") {
            savedTextRef.current = result.savedText;
            externalBannerRef.current = result.externalBannerText;
            dismissedExternalRef.current = null;
            setSavedText(result.savedText);
            setExternalBannerText(result.externalBannerText);
          } else {
            savedTextRef.current = result.savedText;
            externalBannerRef.current = result.externalBannerText;
            dismissedExternalRef.current = result.dismissedExternalText;
            setSavedText(result.savedText);
            setExternalBannerText(result.externalBannerText);
          }
        },
        () => {
          if (!active || next.signal.aborted) return;
          setUnavailable(true);
        },
      );
    };

    const scheduleFallbackSync = () => {
      if (hasLiveNoteObserver(resource)) return;
      clearTimer();
      timer = setTimeout(() => {
        timer = null;
        if (active) sync();
      }, FALLBACK_SYNC_DEBOUNCE_MS);
    };

    const unsubscribeObserver = subscribeNoteObserver(resource, sync);
    const unsubscribeSession = subscribe(scheduleFallbackSync);
    // Sync once on mount in case the note changed between opening and lazy mount.
    sync();

    return () => {
      active = false;
      clearTimer();
      controller?.abort();
      unsubscribeObserver();
      unsubscribeSession();
    };
  }, [calls, resource, subscribe]);

  const reloadExternal = () => {
    const latest = externalBannerRef.current ?? savedTextRef.current;
    const parsed = parseEditorText(latest);
    formatRef.current = parsed.format;
    bufferRef.current = parsed.content;
    savedTextRef.current = latest;
    externalBannerRef.current = null;
    dismissedExternalRef.current = null;
    setSavedText(latest);
    setExternalBannerText(null);
    editorRef.current?.replaceText(parsed.content);
  };

  const dismissExternal = () => {
    dismissedExternalRef.current = externalBannerRef.current;
    externalBannerRef.current = null;
    setExternalBannerText(null);
  };

  const banner = unavailable
    ? <div role="alert" className="type-caption flex shrink-0 items-center gap-1.5 border-b bg-destructive-surface px-3 py-1.5 text-destructive">
      <CircleAlert className="size-3.5 shrink-0" />
      <span className="min-w-0">{i18n.text(messages.noteUnavailable)}</span>
    </div>
    : externalBannerText !== null
      ? <div role="status" className="type-caption flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-warning/10 px-3 py-1.5 text-foreground">
        <span className="flex min-w-0 items-center gap-1.5">
          <TriangleAlert className="size-3.5 shrink-0 text-warning" />
          <span className="min-w-0">{i18n.text(messages.externalChanged)}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          <Button size="xs" variant="outline" onClick={reloadExternal}>{i18n.text(commonMessages.reload)}</Button>
          <Button size="xs" variant="ghost" onClick={dismissExternal}>{i18n.text(messages.dismiss)}</Button>
        </span>
      </div>
      : null;

  return <EditorIsland
    ref={editorRef}
    title={currentTitle}
    filename="note.md"
    text={initial.content}
    banner={banner}
    saveDisabled={unavailable}
    onChange={next => { bufferRef.current = next; }}
    isDirty={content => serializeEditorText(content, formatRef.current) !== savedText}
    onSave={async content => {
      const serialized = serializeEditorText(content, formatRef.current);
      pendingSaveRef.current = serialized;
      try {
        const receipt = await save(serialized);
        if (!receipt.ok) throw Object.assign(new Error(receipt.error.message), receipt.error);
        savedTextRef.current = serialized;
        externalBannerRef.current = null;
        dismissedExternalRef.current = null;
        setSavedText(serialized);
        setExternalBannerText(null);
      } finally {
        if (pendingSaveRef.current === serialized) pendingSaveRef.current = null;
      }
    }}
  />;
}
