import { useCallback, useEffect, useMemo, useRef, useState, type Ref } from "react";
import { useI18n, useRendererApplication, useRendererCalls, useRendererCatalogs, type I18n, type RendererSessionSnapshot } from "@asterism-app/sdk/renderer";
import { LanguageModelCatalog } from "@asterism-app/sdk/contracts";
import { Agent, type AgentMessageSender } from "@asterism-app/builtin-api/contracts";
import { Check, ChevronDown, Clock, Copy, Cpu, DatabaseZap, Download, FileText, Gauge, MessageSquareText, Paperclip, SlidersHorizontal, Timer,
  type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { Markdown, MarkdownDocumentImagesProvider, type MarkdownDocumentImages, BrandMark, Button, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, ActionMenuToggleItem, EmptyState, Spinner, StatusText, ToggleGroup, ToggleGroupItem, useLifetimeSignal, cn } from "@asterism-app/sdk/ui";
import { shareMessages as messages } from "../../../messages/share";
import { WidgetMarkdownProvider } from "../../../widget/provider";
import { widgetMessages } from "../../../messages/widget";
import { conversationMessages } from "../../../messages/conversation";
import { commonMessages } from "../../../messages/common";
import { turnMetricMessages } from "../../../messages/turn-metrics";
import { messageAppearance, messageSenderLabel } from "../../message-presentation";
import { percent } from "../../panel-kit";
import { formatDuration } from "../../diagnostics/format";
import { messageTimeOptions } from "../message-time";
import { initialShareSelection, prependEarlierShareMessages, shareDetailKinds, shareDetails, shareMarkdown, shareMessages, shareSelectionSummary, shareTurnGroups,
  toggleShareSelection, type ShareDetail, type ShareDetailKind, type ShareMessage } from "./share-content";
import { readConversation } from "../read-history";
import { conversationTimeline } from "../timeline";
import type { ConversationHistoryWindow } from "../history-window";
import { observeSharePending, shareImage, shareImageScale, ShareImageSizeError } from "./share-image";
import { FetchShareImage } from "../../share-image-contract";
import shared from "../../../shared/shared.module.css";
import "./share.css";
import styles from "./share-dialog.module.css";

export interface ShareDialogProps {
  snapshot: RendererSessionSnapshot;
  messages: ShareMessage[];
  anchor: string;
  historyWindow: ConversationHistoryWindow;
  earlier: boolean;
  origin: HTMLElement;
  onClose(): void;
}

type Action = "copyImage" | "saveImage" | "copyMarkdown" | "saveMarkdown";
const widths = [720, 960, 1200] as const;
/** Printed in the image, where it cannot be clicked, so the visible text carries the address. */
const siteUrl = "https://asterism.dearain.dev";
/** The same icons name these values in the conversation's turn summary and the Agent's state view. */
const detailIcons: Record<ShareDetailKind, LucideIcon> = { time: Clock, model: Cpu, cache: DatabaseZap, speed: Gauge, duration: Timer };
const detailLabels = { time: messages.detailTime, model: messages.detailModel, cache: messages.detailCache, speed: messages.detailSpeed, duration: messages.detailDuration };

export default function ShareDialog({ snapshot, messages: initial, anchor, historyWindow, earlier: initialEarlier, origin, onClose }: ShareDialogProps) {
  const i18n = useI18n();
  const application = useRendererApplication();
  const catalogs = useRendererCatalogs();
  const { agentId } = historyWindow;
  const lifetime = useLifetimeSignal();
  const [candidates, setCandidates] = useState(initial);
  const [selected, setSelected] = useState(() => initialShareSelection(initial, anchor));
  const [rangeFrom, setRangeFrom] = useState<string | null>(anchor);
  const [width, setWidth] = useState<number>(960);
  const [earlier, setEarlier] = useState(initialEarlier);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<Action | null>(null);
  const [agentTitle, setAgentTitle] = useState<string | null>(null);
  const [detailsShown, setDetailsShown] = useState(true);
  const [detailKinds, setDetailKinds] = useState<ReadonlySet<ShareDetailKind>>(() => new Set(shareDetailKinds));
  const preview = useRef<HTMLDivElement | null>(null);
  const [frameWidth, frameRef] = useLayoutWidth();
  const [documentHeight, setDocumentHeight] = useState(0);
  const [preparing, setPreparing] = useState(true);
  const images = useEmbeddedImages(lifetime);

  useEffect(() => {
    const signal = lifetime();
    void snapshot.resources.get(Agent, agentId, { signal }).then(result => {
      if (result && !signal.aborted) setAgentTitle(result.resource.title);
    }, error => { if (!signal.aborted) console.error("Agent title could not be read for sharing.", error); });
  }, [snapshot, agentId, lifetime]);

  const agentName = agentTitle ?? i18n.text(commonMessages.kindAgent);
  const label = useCallback((message: ShareMessage) => message.sender ? i18n.text(messageSenderLabel(message.sender)) : agentName, [i18n, agentName]);
  const models = useMemo(() => catalogs.get(LanguageModelCatalog)?.languageModels ?? [], [catalogs]);
  const details = useCallback((message: ShareMessage) => detailsShown ? shareDetails(message, detailKinds, models) : [],
    [detailsShown, detailKinds, models]);
  const chosen = useMemo(() => candidates.filter(message => selected.has(message.id)), [candidates, selected]);
  const groups = useMemo(() => shareTurnGroups(candidates), [candidates]);
  const scale = documentHeight ? shareImageScale(width, documentHeight) : 1;
  const zoom = frameWidth ? Math.min(1, frameWidth / width) : 1;
  const idle = busy === null;
  const canExportImage = chosen.length > 0 && idle && !preparing && scale !== null;

  const documentRef = useCallback((element: HTMLDivElement | null) => {
    preview.current = element;
    if (!element) return;
    const observer = new ResizeObserver(() => setDocumentHeight(element.offsetHeight));
    observer.observe(element);
    const disconnect = observeSharePending(element, setPreparing);
    return () => { disconnect(); observer.disconnect(); preview.current = null; };
  }, []);
  const anchorRow = useRef<HTMLButtonElement>(null);

  const toggle = (id: string, range: boolean) => {
    setSelected(current => toggleShareSelection(candidates, current, id, range ? rangeFrom : null));
    setRangeFrom(id);
  };
  const toggleDetail = (kind: ShareDetailKind, shown: boolean) => setDetailKinds(current => {
    const next = new Set(current);
    if (shown) next.add(kind); else next.delete(kind);
    return next;
  });
  const loadEarlier = async () => {
    const signal = lifetime();
    if (loading) return;
    setLoading(true);
    try {
      historyWindow.expand(snapshot.records.index({ scope: "timeline" }));
      const read = await readConversation(snapshot, historyWindow, signal);
      signal.throwIfAborted();
      const timeline = conversationTimeline(read.projection, false);
      const loaded = shareMessages([...timeline.items, ...(timeline.tail ? [timeline.tail] : [])]);
      setCandidates(current => prependEarlierShareMessages(loaded, current));
      setEarlier(read.earlier);
    } catch (error) {
      if (!signal.aborted) { console.error("Share history could not be loaded.", error); toast.error(i18n.text(messages.earlierFailed)); }
    } finally { if (!signal.aborted) setLoading(false); }
  };
  const run = async (action: Action) => {
    const signal = lifetime();
    if (!idle || !chosen.length) return;
    setBusy(action);
    try {
      if (action === "copyImage" || action === "saveImage") {
        if (!preview.current) return;
        const blob = await shareImage(preview.current, signal);
        if (action === "copyImage") await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        else if (!await application.files.save("asterism-excerpt.png", bytes(blob, signal))) return;
      } else {
        // Markdown has no shared header date, so each time carries its own date.
        const markdown = shareMarkdown(chosen, label, message => details(message).map(detail => formatDetail(i18n, detail, "markdown")));
        if (action === "copyMarkdown") await navigator.clipboard.writeText(markdown);
        else if (!await application.files.save("asterism-excerpt.md", bytes(new Blob([markdown], { type: "text/markdown;charset=utf-8" }), signal))) return;
      }
      if (!signal.aborted) toast.success(i18n.text(action.startsWith("copy") ? messages.copied : messages.saved));
    } catch (error) {
      if (!signal.aborted) {
        console.error("Share export failed.", error);
        toast.error(i18n.text(error instanceof ShareImageSizeError ? messages.tooLarge : messages.failed));
      }
    } finally { if (!signal.aborted) setBusy(null); }
  };
  const icon = (action: Action, Icon: typeof Copy) => busy === action ? <Spinner data-icon="inline-start" /> : <Icon data-icon="inline-start" />;
  // Several switches are usually changed together, so toggling keeps the menu open.
  const keepOpen = (event: Event) => event.preventDefault();

  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent aria-describedby={undefined}
      onOpenAutoFocus={event => {
        // Start at the message sharing was opened from; its turn is the initial selection.
        const row = anchorRow.current;
        if (!row) return;
        event.preventDefault();
        row.focus({ preventScroll: true });
        row.scrollIntoView({ block: "center" });
      }}
      onCloseAutoFocus={event => { event.preventDefault(); if (origin.isConnected) origin.focus(); }}
      className={cn("nodrag nopan nokey", styles.dialog)}>
      <DialogHeader className={styles.header}><DialogTitle className="type-section">{i18n.text(messages.share)}</DialogTitle></DialogHeader>
      <div className={styles.layout}>
        <section aria-label={i18n.text(messages.messages)} className={styles.pane}>
          <div className={styles.selectionToolbar}>
            <span className={cn("type-label", styles.selectionCount)} aria-live="polite">
              {i18n.formatMessage(messages.selected, { count: chosen.length, total: candidates.length })}</span>
            <Button variant="ghost" size="xs" disabled={!idle || chosen.length === candidates.length}
              onClick={() => setSelected(new Set(candidates.map(message => message.id)))}>{i18n.text(messages.selectAll)}</Button>
            <Button variant="ghost" size="xs" disabled={!idle || !chosen.length}
              onClick={() => setSelected(new Set())}>{i18n.text(messages.clearSelection)}</Button>
          </div>
          <div className={styles.selectionList}>
            {earlier && <Button variant="ghost" size="sm" className={styles.earlierButton} disabled={loading || !idle}
              onClick={() => { void loadEarlier(); }}>{loading && <Spinner data-icon="inline-start" />}{i18n.text(conversationMessages.earlierMessages)}</Button>}
            {groups.map((group, index) => <div key={group[0]!.id} role="group" className={cn(styles.turnGroup, index > 0 && styles.turnGroupSpaced)}>
              {group.map(message => <SelectionRow key={message.id} ref={message.id === anchor ? anchorRow : undefined}
                message={message} name={label(message)} checked={selected.has(message.id)} disabled={!idle}
                onToggle={range => toggle(message.id, range)} />)}
            </div>)}
          </div>
        </section>
        <section aria-label={i18n.text(messages.preview)} className={cn(styles.pane, styles.previewPane)}>
          <div className={styles.previewToolbar}>
            <div className={shared.row}>
              <ToggleGroup type="single" variant="segmented" value={String(width)} aria-label={i18n.text(messages.width)} disabled={!idle}
                onValueChange={value => { if (value) setWidth(Number(value)); }}>
                {widths.map(value => <ToggleGroupItem key={value} value={String(value)} className={styles.widthSegment}>{value}</ToggleGroupItem>)}
              </ToggleGroup>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="xs" disabled={!idle}>
                    <SlidersHorizontal data-icon="inline-start" />{i18n.text(messages.details)}<ChevronDown className={shared.muted} />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className={cn("nodrag nopan nokey", styles.detailsMenu)}>
                  <ActionMenuToggleItem checked={detailsShown} onCheckedChange={setDetailsShown} onSelect={keepOpen}>
                    <MessageSquareText />{i18n.text(messages.detailsShown)}
                  </ActionMenuToggleItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuGroup>
                    {shareDetailKinds.map(kind => {
                      const Icon = detailIcons[kind];
                      return <ActionMenuToggleItem key={kind} checked={detailKinds.has(kind)} disabled={!detailsShown}
                        onCheckedChange={shown => toggleDetail(kind, shown)} onSelect={keepOpen}>
                        <Icon />{i18n.text(detailLabels[kind])}
                      </ActionMenuToggleItem>;
                    })}
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            {chosen.length > 0 && (preparing
              ? <StatusText tone="progress">{i18n.text(messages.preparing)}</StatusText>
              : scale === null
              ? <StatusText tone="warning">{i18n.text(messages.tooLarge)}</StatusText>
              : <span className={cn("type-caption", shared.shrink, shared.tabular)}>{i18n.formatMessage(messages.size,
                { width: Math.floor(width * scale), height: Math.floor(documentHeight * scale) })}</span>)}
          </div>
          <div tabIndex={0} role="region" aria-label={i18n.text(messages.preview)} aria-busy={chosen.length > 0 && preparing}
            className={styles.previewScroll}>
            <div ref={frameRef} className={styles.previewFrame}>
              {chosen.length > 0
                ? <div className={styles.previewCard} inert={busy === "copyImage" || busy === "saveImage"}
                  style={{ width: width * zoom, height: documentHeight * zoom || undefined }}>
                  <div style={{ width, transform: `scale(${zoom})`, transformOrigin: "top left" }}>
                    <MarkdownDocumentImagesProvider value={images}>
                      <WidgetMarkdownProvider>
                        <ShareDocument ref={documentRef} width={width} title={agentName} messages={chosen} label={label} details={details} />
                      </WidgetMarkdownProvider>
                    </MarkdownDocumentImagesProvider>
                  </div>
                </div>
                : <EmptyState className={styles.emptyPreview} icon={<FileText />} label={i18n.text(messages.selectMessages)} />}
            </div>
          </div>
        </section>
      </div>
      <DialogFooter className={styles.footer}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" disabled={!chosen.length || !idle}>
              {busy === "copyMarkdown" || busy === "saveMarkdown" ? <Spinner data-icon="inline-start" /> : <FileText data-icon="inline-start" />}
              {i18n.text(messages.markdown)}<ChevronDown className={shared.muted} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="nodrag nopan nokey">
            <DropdownMenuGroup>
              <DropdownMenuItem onSelect={() => { void run("copyMarkdown"); }}><Copy />{i18n.text(messages.copyMarkdown)}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => { void run("saveMarkdown"); }}><Download />{i18n.text(messages.saveMarkdown)}</DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <div className={styles.footerActions}>
          <Button variant="outline" disabled={!canExportImage} onClick={() => { void run("saveImage"); }}>
            {icon("saveImage", Download)}{i18n.text(messages.saveImage)}</Button>
          <Button disabled={!canExportImage} onClick={() => { void run("copyImage"); }}>
            {icon("copyImage", Copy)}{i18n.text(messages.copyImage)}</Button>
        </div>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

/**
 * The image places each value beside its icon, so only the value is written; Markdown has no icons and names the bare numbers.
 * Image times are read against the header date; Markdown times carry their own date.
 */
function formatDetail(i18n: I18n, detail: ShareDetail, form: "image" | "markdown", reference?: string): string {
  switch (detail.kind) {
    case "time": {
      const date = new Date(detail.at);
      return i18n.formatDate(date.getTime(), form === "image" && reference ? messageTimeOptions(date, new Date(reference))
        : { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
    }
    case "model": return detail.name;
    case "cache": {
      const value = percent(i18n, detail.read, detail.input, 1);
      return form === "image" ? value : i18n.formatMessage(messages.cacheValue, { value });
    }
    case "speed": return i18n.formatMessage(turnMetricMessages.tps, { value: i18n.formatNumber(detail.tokensPerSecond, { maximumFractionDigits: 1 }) });
    case "duration": {
      const value = formatDuration(i18n, detail.ms);
      return form === "image" ? value : i18n.formatMessage(messages.durationValue, { value });
    }
  }
}

/** A row toggles its message; Shift extends the previous toggle's state across the range. */
function SelectionRow({ ref, message, name, checked, disabled, onToggle }: {
  ref?: Ref<HTMLButtonElement>; message: ShareMessage; name: string; checked: boolean; disabled: boolean;
  onToggle(range: boolean): void;
}) {
  const i18n = useI18n();
  const Icon = senderIcon(message.sender);
  const summary = useMemo(() => shareSelectionSummary(message.markdown, i18n.text(widgetMessages.title))
    || message.attachments.join(", "), [message, i18n]);
  const time = message.createdAt ? new Date(message.createdAt) : null;
  return <button ref={ref} type="button" role="checkbox" aria-checked={checked} disabled={disabled}
    onClick={event => onToggle(event.shiftKey)}
    className={cn(styles.selectionRow, checked && styles.selectionRowChecked)}>
    <span aria-hidden="true" className={cn(styles.selectionCheckbox, checked && styles.selectionCheckboxChecked)}>{checked && <Check size={12} />}</span>
    <span className={styles.selectionBody}>
      <span className={cn("type-label", shared.rowSm)}>
        <Icon size={12} className={shared.shrink} aria-hidden="true" />
        <span className={shared.truncateGrow}>{name}</span>
        {time && <time dateTime={message.createdAt!} className={styles.selectionTime}>
          {i18n.formatDate(time.getTime(), messageTimeOptions(time, new Date()))}</time>}
      </span>
      <span className={cn(styles.selectionSummary, checked && shared.foreground)}>{summary}</span>
    </span>
  </button>;
}

/** The captured surface. Its own px sizes and light tokens keep the image independent of the dialog's scale and color scheme. */
function ShareDocument({ ref, width, title, messages, label, details }: {
  ref: (element: HTMLDivElement | null) => void; width: number; title: string; messages: readonly ShareMessage[];
  label(message: ShareMessage): string; details(message: ShareMessage): ShareDetail[];
}) {
  const i18n = useI18n();
  const first = messages.find(message => message.createdAt)?.createdAt ?? undefined;
  return <div ref={ref} className="share-document" style={{ width }}>
    <div className="share-card">
      <header className="share-header">
        <span className="share-title">{title}</span>
        {first && <time className="share-date" dateTime={first}>{i18n.formatDate(Date.parse(first), { dateStyle: "long" })}</time>}
      </header>
      <div className="share-turns">{shareTurnGroups(messages).map(turn => <section key={turn[0]!.turnId} className="share-turn">
        {turn.map(message => <ShareDocumentMessage key={message.id} message={message} name={label(message)}
          details={details(message).map(detail => ({ kind: detail.kind, text: formatDetail(i18n, detail, "image", first) }))} />)}
      </section>)}</div>
    </div>
    <footer className="share-footer"><a href={siteUrl} target="_blank" rel="noopener noreferrer">
      <BrandMark />Asterism<span className="share-footer-url">· {siteUrl.replace(/^https:\/\//u, "")}</span>
    </a></footer>
  </div>;
}

function ShareDocumentMessage({ message, name, details }: { message: ShareMessage; name: string; details: { kind: ShareDetailKind; text: string }[] }) {
  const kind = message.sender?.kind ?? "reply";
  const Icon = senderIcon(message.sender);
  const body = message.markdown.trim() && <Markdown document>{message.markdown}</Markdown>;
  return <article className="share-message" data-kind={kind}>
    {(kind === "agent" || kind === "event") && <p className="share-sender"><Icon aria-hidden="true" />{name}</p>}
    {message.attachments.length > 0 && <div className="share-attachments">
      {message.attachments.map((file, index) => <span key={index} className="share-attachment"><Paperclip aria-hidden="true" />{file}</span>)}
    </div>}
    {body && (kind === "reply" ? body : <div className="share-bubble">{body}</div>)}
    {details.length > 0 && <p className="share-details">{details.map(detail => {
      const DetailIcon = detailIcons[detail.kind];
      return <span key={detail.kind} className="share-detail"><DetailIcon aria-hidden="true" />{detail.text}</span>;
    })}</p>}
  </article>;
}

function senderIcon(sender: AgentMessageSender | null) {
  return messageAppearance[sender?.kind ?? "agent"].Icon;
}

/** Remote images fetched once per dialog, so selection changes and repeated sites reuse the same embedded data. */
function useEmbeddedImages(lifetime: () => AbortSignal): MarkdownDocumentImages {
  const calls = useRendererCalls();
  return useMemo(() => {
    const loaded = new Map<string, Promise<string>>();
    return { load(url) {
      let image = loaded.get(url);
      if (!image) {
        image = calls.invoke(FetchShareImage, { url }, { signal: lifetime() }).then(result => result.dataUrl);
        loaded.set(url, image);
      }
      return image;
    } };
    // The lifetime accessor reads the current signal when called; its identity changes each render and must not reset the cache.
  }, [calls]);
}

/** Content-box width of an element, tracked through resizes. */
function useLayoutWidth(): [number, (element: HTMLDivElement | null) => (() => void) | undefined] {
  const [width, setWidth] = useState(0);
  const ref = useCallback((element: HTMLDivElement | null) => {
    if (!element) return;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [width, ref];
}

async function* bytes(blob: Blob, signal: AbortSignal) {
  for await (const chunk of blob.stream()) { signal.throwIfAborted(); yield chunk; }
}
