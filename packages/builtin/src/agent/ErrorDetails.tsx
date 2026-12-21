import { useMemo, useState, type ReactNode } from "react";
import { ChevronRight, Copy, FileText } from "lucide-react";
import { toast } from "sonner";
import { useI18n } from "@asterism-app/sdk/renderer";
import type { ErrorDetails } from "@asterism-app/sdk/contracts";
import {
  Badge, Button, CodeText, Collapsible, CollapsibleContent, CollapsibleTrigger, Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle, DialogTrigger, IconButton, ScrollArea, cn,
} from "@asterism-app/sdk/ui";
import { errorDetailMessages as messages } from "../messages/errors";
import { errorView, type ErrorText, type ErrorTextKind, type ErrorView } from "./error-presentation";
import shared from "../shared/shared.module.css";
import styles from "./agent.module.css";

const textLabels = {
  message: messages.ownMessage, body: messages.body, event: messages.event, stream: messages.stream, data: messages.data, stack: messages.stack,
} as const satisfies Record<ErrorTextKind, unknown>;
/** Received content explains the failure and starts open; local diagnostics start folded. */
const openByDefault: ReadonlySet<ErrorTextKind> = new Set(["message", "body", "event", "stream"]);

/**
 * Transient and historical inline feedback share details. The dialog organizes the recorded fields for reading, with received
 * payloads re-indented; copying the whole dialog still yields the recorded details verbatim, including the full cause chain.
 */
export function ExecutionErrorDetails({ code, details }: { code: string; details: ErrorDetails }) {
  const i18n = useI18n();
  const [copying, setCopying] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const view = useMemo(() => errorView(details), [details]);
  const copy = async () => {
    if (copying) return;
    setCopying(true); setCopyFailed(false);
    try { await navigator.clipboard.writeText(JSON.stringify({ category: code, error: details }, null, 2)); setCopied(true); }
    catch { setCopyFailed(true); }
    finally { setCopying(false); }
  };
  return <div className={styles.errorBar}>
    {details.httpStatus !== undefined && <Badge variant="outline">HTTP {details.httpStatus}</Badge>}
    <Dialog>
      <DialogTrigger asChild><Button variant="ghost" size="xs"><FileText />{i18n.text(messages.view)}</Button></DialogTrigger>
      <DialogContent size="wide" className={cn("nodrag nopan nokey", styles.errorDialog)}>
        <DialogHeader className={styles.errorDialogHeader}>
          <DialogTitle className={styles.errorTitle}>
            {i18n.text(messages.title)}
            {details.httpStatus !== undefined && <Badge variant="destructive">HTTP {details.httpStatus}</Badge>}
            <Badge variant="outline" className={shared.mono}>{code}</Badge>
          </DialogTitle>
        </DialogHeader>
        {/* Shrink the viewport with the body; a percentage height can stay indefinite in a max-height dialog. */}
        <ScrollArea className={styles.errorScroll} contentClassName={styles.errorScrollContent} viewportClassName={styles.errorScrollViewport}
          viewportProps={{ tabIndex: 0, role: "region", "aria-label": i18n.text(messages.title) }}>
          <div className={styles.errorBody}>
            <ErrorSummary view={view} description />
            <ErrorSections view={view} />
            {view.causes.length > 0 && <section className={styles.errorCauses}>
              <h3 className="type-label">{i18n.text(messages.causes)}</h3>
              {view.causes.map((cause, index) => <ErrorCause key={index} view={cause} />)}
            </section>}
          </div>
        </ScrollArea>
        <DialogFooter className={styles.errorDialogFooter}>
          {copyFailed && <p role="alert" className={cn("type-caption", styles.errorCopyFailed)}>{i18n.text(messages.copyFailed)}</p>}
          <Button variant="outline" disabled={copying} onClick={copy}><Copy />{i18n.text(copied ? messages.copied : messages.copy)}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}

/** The explanation first, then the identifying facts that are present. */
function ErrorSummary({ view, description = false }: { view: ErrorView; description?: boolean }) {
  const i18n = useI18n();
  const facts: [string, ReactNode][] = [];
  if (view.name !== undefined) facts.push([i18n.text(messages.name), view.name]);
  if (view.code !== undefined) facts.push([i18n.text(messages.code), view.code]);
  if (view.upstream?.code !== undefined) facts.push([i18n.text(messages.upstreamCode), view.upstream.code]);
  if (view.statusCode !== undefined) facts.push([i18n.text(messages.statusCode), String(view.statusCode)]);
  const summary = view.summary ?? i18n.text(messages.noMessage);
  const fromUpstream = view.upstream !== undefined && view.summary === view.upstream.message;
  return <div className={styles.errorSummary}>
    {fromUpstream && <p className="type-label">{i18n.text(messages.upstreamMessage)}</p>}
    {description
      ? <DialogDescription className={cn("type-body", styles.errorMessage, !view.summary && shared.muted)}>{summary}</DialogDescription>
      : <p className={cn("type-body", styles.errorMessage, !view.summary && shared.muted)}>{summary}</p>}
    {(facts.length > 0 || view.message !== undefined) && <dl className={styles.errorFacts}>
      {facts.map(([label, value]) => <div key={label} className={styles.errorFact}>
        <dt className="type-caption">{label}</dt>
        <dd className={cn("type-caption", shared.mono, shared.foreground)}>{value}</dd>
      </div>)}
      {view.message !== undefined && <div className={styles.errorFact}>
        <dt className="type-caption">{i18n.text(messages.ownMessage)}</dt>
        <dd className={cn("type-caption", shared.foreground, shared.preWrapAnywhere)}>{view.message}</dd>
      </div>}
    </dl>}
  </div>;
}

function ErrorSections({ view }: { view: ErrorView }) {
  const i18n = useI18n();
  if (!view.texts.length && !view.headers.length) return null;
  return <div className={styles.errorSections}>
    {view.texts.map(text => <ErrorTextSection key={text.kind} text={text} />)}
    {view.headers.length > 0 && <ErrorSection label={i18n.text(messages.headers)} count={view.headers.length}
      copyText={() => view.headers.map(([name, value]) => name + ": " + value).join("\n")}>
      <dl className={styles.errorHeaders}>
        {view.headers.map(([name, value]) => <div key={name} className={styles.errorHeaderRow}>
          <dt className={cn(shared.mono, shared.muted)}>{name}</dt>
          <dd className={cn(shared.mono, shared.breakAll)}>{value}</dd>
        </div>)}
      </dl>
    </ErrorSection>}
  </div>;
}

function ErrorTextSection({ text }: { text: ErrorText }) {
  const i18n = useI18n();
  return <ErrorSection label={i18n.text(textLabels[text.kind])} defaultOpen={openByDefault.has(text.kind)}
    badge={text.language === "json" ? "JSON" : undefined} copyText={() => text.text}>
    <div className={styles.errorCode}>
      <CodeText contents={text.text} language={text.language} overflow="wrap" lineNumbers={text.text.includes("\n")} />
    </div>
  </ErrorSection>;
}

/** A folding section whose header names the field and copies its displayed content. */
function ErrorSection({ label, badge, count, defaultOpen = false, copyText, children }: {
  label: string; badge?: string; count?: number; defaultOpen?: boolean; copyText(): string; children: ReactNode;
}) {
  const i18n = useI18n();
  const [open, setOpen] = useState(defaultOpen);
  const copy = () => {
    navigator.clipboard.writeText(copyText()).then(
      () => { toast.success(i18n.text(messages.sectionCopied)); },
      () => { toast.error(i18n.text(messages.copyFailed)); });
  };
  return <Collapsible open={open} onOpenChange={setOpen} className={cn("surface-group", styles.errorSection)}>
    <div className={styles.errorSectionHeader}>
      <CollapsibleTrigger asChild>
        <Button variant="ghost" size="sm" className={styles.errorSectionTrigger}>
          <ChevronRight aria-hidden="true" className={cn(styles.errorChevron, open && styles.errorChevronOpen)} />
          <span className={shared.truncate}>{label}</span>
          {count !== undefined && <span className={cn("type-caption", shared.tabular)}>{count}</span>}
          {badge && <Badge variant="secondary" className={styles.errorSectionBadge}>{badge}</Badge>}
        </Button>
      </CollapsibleTrigger>
      <IconButton size="icon-xs" variant="ghost" label={i18n.formatMessage(messages.copySection, { section: label })} onClick={copy}><Copy /></IconButton>
    </div>
    <CollapsibleContent className={styles.errorSectionContent}>{children}</CollapsibleContent>
  </Collapsible>;
}

/** One link of the cause chain, folded to its explanation until opened. */
function ErrorCause({ view }: { view: ErrorView }) {
  const i18n = useI18n();
  const [open, setOpen] = useState(false);
  return <Collapsible open={open} onOpenChange={setOpen} className={cn("surface-group", styles.errorSection)}>
    <CollapsibleTrigger asChild>
      <Button variant="ghost" size="sm" className={styles.errorCauseTrigger}>
        <ChevronRight aria-hidden="true" className={cn(styles.errorChevron, open && styles.errorChevronOpen)} />
        {view.name !== undefined && <span className={cn(shared.mono, shared.shrink)}>{view.name}</span>}
        <span className={cn(shared.truncate, shared.muted)}>{view.summary ?? i18n.text(messages.noMessage)}</span>
      </Button>
    </CollapsibleTrigger>
    <CollapsibleContent className={cn(styles.errorSectionContent, styles.errorCauseBody)}>
      <ErrorSummary view={view} />
      <ErrorSections view={view} />
      {view.causes.map((cause, index) => <ErrorCause key={index} view={cause} />)}
    </CollapsibleContent>
  </Collapsible>;
}
