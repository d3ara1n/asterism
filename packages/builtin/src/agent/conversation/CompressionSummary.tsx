import { useI18n, useRendererViewState } from "@asterism-app/sdk/renderer";
import { Markdown, Button, Collapsible, CollapsibleContent, CollapsibleTrigger, Marker, MarkerContent, MarkerIcon } from "@asterism-app/sdk/ui";
import { ChevronRight } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { conversationMessages } from "../../messages/conversation";
import type { CheckpointDisplay } from "../checkpoint-display";
import { conversationTransition, immediateTransition } from "./motion";
import { viewStateKeys } from "./view-state";
import styles from "./timeline.module.css";

export function CheckpointBody({ checkpoint }: { checkpoint: CheckpointDisplay }) {
  const i18n = useI18n();
  if (checkpoint.kind === "summary") return <Markdown>{checkpoint.text}</Markdown>;
  return checkpoint.text ? <Markdown>{checkpoint.text}</Markdown>
    : i18n.formatMessage(conversationMessages.nativeCheckpoint, { protocol: checkpoint.protocol, model: checkpoint.model });
}

/** Expanding the checkpoint never loads the original records. */
export function CompressionSummary({ checkpoint }: { checkpoint: CheckpointDisplay }) {
  const i18n = useI18n();
  const [open, setOpen] = useRendererViewState(viewStateKeys.disclosure, false);
  const reducedMotion = useReducedMotion();
  return <Collapsible open={open} onOpenChange={setOpen}>
    <Marker variant="separator" asChild><CollapsibleTrigger asChild>
      <Button type="button" variant="ghost" size="sm" className={styles.compressionTrigger}>
        <MarkerIcon className={styles.compressionIcon}><motion.span className={styles.compressionChevron} initial={false}
          animate={{ rotate: open ? 90 : 0 }} transition={reducedMotion ? immediateTransition : conversationTransition}>
          <ChevronRight size={14} />
        </motion.span></MarkerIcon>
        <MarkerContent>{i18n.text(checkpoint.kind === "native" ? conversationMessages.nativeCompaction : conversationMessages.compressedHistory)}</MarkerContent>
      </Button>
    </CollapsibleTrigger></Marker>
    <CollapsibleContent className={styles.compressionContent}><CheckpointBody checkpoint={checkpoint} /></CollapsibleContent>
  </Collapsible>;
}
