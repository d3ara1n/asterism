import { Component, lazy, Suspense, type ReactNode } from "react";
import { Download } from "lucide-react";
import { useI18n } from "@asterism-app/sdk/renderer";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, StatefulButton, Spinner } from "@asterism-app/sdk/ui";
import { mediaMessages as messages } from "../messages/media";
import styles from "./shared.module.css";

const PdfPreview = lazy(() => import("./pdf-preview"));

class PreviewBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

export function PdfPreviewDialog({ onOpenChange, name, details, openFile, saving, save }: {
  onOpenChange(open: boolean): void; name: string; details: string; openFile(): AsyncIterable<Uint8Array>; saving: boolean; save(): void;
}) {
  const i18n = useI18n();
  return <Dialog open onOpenChange={onOpenChange}>
    <DialogContent size="preview" className={styles.pdfDialog}>
      <DialogHeader><DialogTitle className={styles.breakAll}>{name}</DialogTitle><DialogDescription>{details}</DialogDescription></DialogHeader>
      <PreviewBoundary fallback={<p role="alert">{i18n.text(messages.unavailable)}</p>}>
        <Suspense fallback={<div className={styles.centeredFill}><Spinner /></div>}>
          <PdfPreview openFile={openFile} />
        </Suspense>
      </PreviewBoundary>
      <div className={styles.dialogFooterEnd}><StatefulButton variant="outline" busy={saving} onClick={save}>
        <Download data-icon="inline-start" />{i18n.text(messages.saveAs)}
      </StatefulButton></div>
    </DialogContent>
  </Dialog>;
}
