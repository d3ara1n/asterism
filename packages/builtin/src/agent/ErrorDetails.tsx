import { useState } from "react";
import { Copy, FileText } from "lucide-react";
import { useI18n } from "@asterism-app/sdk/renderer";
import type { ErrorDetails } from "@asterism-app/sdk/contracts";
import { JsonView, ScrollArea, Button, Badge, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger, cn } from "@asterism-app/sdk/ui";
import { errorDetailMessages as messages } from "../messages/errors";
import shared from "../shared/shared.module.css";
import styles from "./agent.module.css";

/** Transient and historical inline feedback share details; response bodies are displayed verbatim, and copying includes the full cause chain. */
export function ExecutionErrorDetails({ code, details }: { code: string; details: ErrorDetails }) {
  const i18n = useI18n();
  const [copying, setCopying] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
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
          <DialogTitle>{i18n.text(messages.title)}{details.httpStatus !== undefined && ` · HTTP ${details.httpStatus}`}</DialogTitle>
        </DialogHeader>
        {/* Shrink the viewport with the body; a percentage height can stay indefinite in a max-height dialog. */}
        <ScrollArea className={styles.errorScroll} contentClassName={styles.errorScrollContent} viewportClassName={styles.errorScrollViewport}
          viewportProps={{ tabIndex: 0, role: "region", "aria-label": i18n.text(messages.title) }}>
          <div className={styles.errorBody}>
            <DialogDescription className={shared.preWrapAnywhere}>{details.message}</DialogDescription>
            {(details.rawResponse !== undefined || details.rawEvent !== undefined) && <section className={shared.toolStack}>
              <h3 className="type-label">{i18n.text(messages.raw)}</h3>
              <JsonView scrollable={false} value={details.rawResponse ?? details.rawEvent} />
            </section>}
            {details.responseBody !== undefined && <section className={shared.toolStack}>
              <h3 className="type-label">{i18n.text(messages.body)}</h3>
              <JsonView scrollable={false} value={details.responseBody} />
            </section>}
            <section className={shared.toolStack}>
              <h3 className="type-label">{i18n.text(messages.diagnostic)}</h3>
              <JsonView scrollable={false} value={{ category: code, error: details }} />
            </section>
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
