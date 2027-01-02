import { IconButton, cn, Button, failureDisplay, InputGroup, InputGroupAddon, Kbd, useDelayedBusy } from "@asterism-app/sdk/ui";
import { useI18n, useRendererApplication, useRendererResource } from "@asterism-app/sdk/renderer";
import type { UiText } from "@asterism-app/sdk/contracts";
import { Square, ArrowUp, Paperclip, FileType } from "lucide-react";
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState, useSyncExternalStore, type DragEvent, type ReactNode, type RefObject } from "react";
import { composerContent, composerTextLimit, type MessageDraft } from "./draft";
import { PredictAgentInput, type InputPrediction } from "../data";
import type { AgentExecutionState } from "../state";
import { AttachFiles, DraftFiles, fileInputEvents } from "./Files";
import { ComposerEditor, type ComposerEditorHandle } from "./composer-editor";
import { classifyFileDrop, droppedDirectoryPaths, droppedPathText, isFileDrag } from "./file-drop";
import { toast } from "sonner";

import { commonMessages } from "../../messages/common";
import { conversationMessages } from "../../messages/conversation";
import { mediaMessages } from "../../messages/media";
import { conversationTransition, immediateTransition } from "./motion";
import shared from "../../shared/shared.module.css";
import styles from "./composer.module.css";

const fileDropTargets = [
  { id: "attach", label: conversationMessages.attachOrLinkFolders, Icon: Paperclip },
  { id: "paths", label: conversationMessages.insertPaths, Icon: FileType },
] as const;
type FileDropTarget = typeof fileDropTargets[number]["id"];

function dropTarget(target: EventTarget): FileDropTarget | null {
  const id = target instanceof Element && target.closest("[data-file-drop]")?.getAttribute("data-file-drop");
  return id === "attach" || id === "paths" ? id : null;
}

/**
 * The input tray: a shell holding the drafts box, the editor sheet and the toolbar lip, so everything that shapes the next
 * message reads as one object. The conversation places its execution edge light on the tray's top edge.
 * The tray does not clip: the reference menu opens above the editor.
 * The tray matches the card content corner rather than exceeding it; the wide footer gap keeps the two edges apart,
 * and the editor sheet nests concentrically inside the tray's padding and border.
 */
export function ComposerTray({ children }: { children: ReactNode }) {
  return <div className={styles.tray}>
    {children}
  </div>;
}

/** Send and stop share one round slot, so the action row keeps its width when execution starts or ends. */
function PrimaryActionSlot({ swapKey, children }: { swapKey: string; children: ReactNode }) {
  const reducedMotion = useReducedMotion() === true;
  return <div className={styles.primaryActionSlot}>
    <AnimatePresence initial={false}>
      <motion.div key={swapKey} className={styles.primaryActionLayer}
        initial={{ opacity: 0, scale: 0.6, rotate: -45 }} animate={{ opacity: 1, scale: 1, rotate: 0 }} exit={{ opacity: 0, scale: 0.6, rotate: 45 }}
        transition={reducedMotion ? immediateTransition : conversationTransition}>
        <LeavingInert>{children}</LeavingInert>
      </motion.div>
    </AnimatePresence>
  </div>;
}
/** A leaving action finishes its exit without accepting clicks or focus. */
function LeavingInert({ children }: { children: ReactNode }) {
  const present = useIsPresent();
  return <div className={styles.contents} inert={!present}>{children}</div>;
}

function ContextActions({ predicted, hasDraft, incomplete, saveDisabled, controlDisabled, onSave, onEdit, onContinue }: {
  predicted: boolean; hasDraft: boolean; incomplete: boolean; saveDisabled: boolean; controlDisabled: boolean;
  onSave(): void; onEdit(): void; onContinue(): void;
}) {
  const i18n = useI18n();
  const reducedMotion = useReducedMotion();
  const action = (key: string, label: string, disabled: boolean, onClick: () => void, shortcut?: "Control+Enter" | "Tab") =>
    <motion.div key={key} className={styles.contextAction}
      initial={{ opacity: 0, x: 6, scale: 0.96 }} animate={{ opacity: 1, x: 0, scale: 1 }} exit={{ opacity: 0, x: 6, scale: 0.96 }}
      transition={reducedMotion ? immediateTransition : conversationTransition}>
      <LeavingInert>
        <Button type="button" size="sm" variant="outline" className={styles.pillButton} disabled={disabled} onClick={onClick}
          aria-keyshortcuts={shortcut}>
          {label}{shortcut && <Kbd>{shortcut === "Control+Enter" ? "Ctrl+Enter" : shortcut}</Kbd>}
        </Button>
      </LeavingInert>
    </motion.div>;
  return <AnimatePresence initial={false} mode="popLayout" anchorX="right">
    {hasDraft && action("save", i18n.text(conversationMessages.saveDraft), saveDisabled, onSave, "Control+Enter")}
    {predicted ? action("edit", i18n.text(conversationMessages.editPrediction), controlDisabled, onEdit, "Tab")
      : incomplete && action("continue", i18n.text(conversationMessages.continue), controlDisabled, onContinue)}
  </AnimatePresence>;
}

export function MessageComposer({ draft, prediction, inputRef, ready, executionState, writable, onSend, onSave, onCancel, onContinue, onAttachDirectories }: {
  draft: MessageDraft; prediction: InputPrediction; inputRef: RefObject<ComposerEditorHandle | null>;
  ready: boolean; executionState: AgentExecutionState; writable: boolean;
  onSend(): Promise<void>; onSave(): Promise<unknown>; onCancel(): Promise<unknown>; onContinue(): Promise<void>;
  onAttachDirectories?(paths: readonly string[]): Promise<void>;
}) {
  const i18n = useI18n();
  const { pathForFile, capabilities } = useRendererApplication();
  const supportsLocalPaths = capabilities?.pathForFile !== false;
  const reducedMotion = useReducedMotion() === true;
  const [fileDrag, setFileDrag] = useState<FileDropTarget | "over" | null>(null);
  const state = useSyncExternalStore(draft.subscribe, draft.getSnapshot);
  const [controlPending, setControlPending] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const control = async (work: () => Promise<unknown>) => {
    if (controlPending) return;
    setControlPending(true);
    try { await work(); } finally { setControlPending(false); }
  };
  const running = executionState === "running";
  const cancelDisabled = !ready || controlPending;
  const busy = state.locked;
  const dropsEnabled = ready && !busy;
  const object = useRendererResource();
  const { visible, hasDraft, pending } = composerContent(state, prediction);
  const replyId = writable && visible?.status === "idle" ? visible.replyId : null;
  useEffect(() => {
    if (!replyId) return;
    const failed = (failure: unknown) => toast.error(i18n.text(failureDisplay(failure, conversationMessages.predictionFailed)));
    void object.invoke(PredictAgentInput, { replyId }).then(result => {
      if (!result.ok) failed(result.error);
    }, failed);
  }, [object, replyId, i18n]);
  const predicted = visible?.status === "ready" ? visible.text : null;
  const generating = visible?.status === "generating";
  const showPredicting = useDelayedBusy(generating, { busyDelay: 500, busyMinDuration: 0 });
  const saveDisabled = busy || !ready || state.uploading || !hasDraft;
  const saveDraft = () => { if (!saveDisabled) void onSave(); };
  const onFileError = (error: UiText) => toast.error(i18n.text(error));
  const fileEvents = fileInputEvents(draft, !dropsEnabled, onFileError);
  // Capture file drags before the editor or workbench can interpret them. Text and references pass through.
  const onFileDrag = (event: DragEvent) => {
    if (!isFileDrag(event.dataTransfer.types)) return;
    event.preventDefault(); event.stopPropagation();
    const { locked, uploading } = draft.getSnapshot();
    const enabled = ready && !locked;
    if (!supportsLocalPaths) {
      const canAttach = enabled && !uploading;
      setFileDrag(canAttach ? "attach" : null);
      event.dataTransfer.dropEffect = canAttach ? "copy" : "none";
      return;
    }
    const target = dropTarget(event.target);
    setFileDrag(enabled ? target ?? "over" : null);
    event.dataTransfer.dropEffect = enabled && target && (target !== "attach" || !uploading) ? "copy" : "none";
  };
  const onDrop = (event: DragEvent) => {
    if (!isFileDrag(event.dataTransfer.types)) return;
    event.preventDefault(); event.stopPropagation();
    setFileDrag(null);
    const { locked, uploading } = draft.getSnapshot();
    if (!ready || locked) return;
    const dropped = classifyFileDrop(event.dataTransfer);
    const target = supportsLocalPaths ? dropTarget(event.target) : "attach";
    if (target === "paths") {
      const text = droppedPathText(dropped.all, pathForFile);
      if (text === null) toast.error(i18n.text(conversationMessages.pathsUnavailable));
      else if (inputRef.current?.appendText(text) === "tooLong") {
        toast.error(i18n.formatMessage(conversationMessages.inputTooLong, { limit: composerTextLimit }));
      }
      return;
    }
    if (target === "attach") {
      if (dropped.directories.length > 0) {
        if (!supportsLocalPaths || !onAttachDirectories) {
          onFileError(mediaMessages.folderDrop);
        } else {
          const paths = droppedDirectoryPaths(dropped.directories, pathForFile);
          if (paths === null) toast.error(i18n.text(conversationMessages.directoriesUnavailable));
          else void onAttachDirectories(paths);
        }
      }
      if (dropped.files.length > 0 && !uploading) void draft.add(dropped.files, onFileError);
    }
  };
  return <form ref={form} onPaste={fileEvents.onPaste}
    onSubmit={event => { event.preventDefault(); void onSend(); }}>
  {/* The editor sheet rests inside the tray, raised by the same faint edge shadow as card content. */}
  <InputGroup className={styles.editorSheet}
    onDragEnterCapture={onFileDrag} onDragOverCapture={onFileDrag} onDropCapture={onDrop}
    onDragLeave={event => {
      if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setFileDrag(null);
    }}>
    <ComposerEditor ref={inputRef} value={state.text} disabled={busy} onChange={draft.setText}
      onSubmit={() => form.current?.requestSubmit()} onSaveDraft={saveDraft}
      label={i18n.formatMessage(conversationMessages.messagePlaceholder)}
      prediction={predicted}
      placeholder={i18n.formatMessage(conversationMessages.inputPlaceholder)} />
    <InputGroupAddon align="block-end" data-disabled={busy} className={styles.toolbar}>
      <AttachFiles draft={draft} disabled={busy || !ready} onError={onFileError} />
      <DraftFiles draft={draft} disabled={busy} />
      {generating && showPredicting && <span role="status" className={cn("type-caption", styles.predictionHint, !reducedMotion && shared.pulse)}>
        {i18n.text(conversationMessages.predicting)}
      </span>}
      <ContextActions predicted={!!predicted} hasDraft={hasDraft} incomplete={executionState === "incomplete"}
        saveDisabled={saveDisabled} controlDisabled={!writable || controlPending} onSave={saveDraft}
        onEdit={() => inputRef.current?.editPrediction()} onContinue={() => void control(onContinue)} />
      <PrimaryActionSlot swapKey={running ? "stop" : "send"}>
        {running ? <IconButton type="button" variant="secondary" size="icon-sm" className={styles.pillButton} disabled={cancelDisabled}
          label={i18n.formatMessage(conversationMessages.stop)} onClick={() => { void control(onCancel); }}>
          <Square size={12} className={styles.stopIcon} />
        </IconButton> : <IconButton type="submit" variant="default" size="icon-sm" className={styles.sendButton}
          disabled={!writable || state.uploading || !pending}
          label={i18n.formatMessage(predicted ? conversationMessages.sendPrediction : commonMessages.sendMessage)}><ArrowUp /></IconButton>}
      </PrimaryActionSlot>
    </InputGroupAddon>
    {dropsEnabled && fileDrag && (supportsLocalPaths
      ? <div className={styles.dropOverlayGrid}>
        {fileDropTargets.map(({ id, label, Icon }) => {
          const disabled = id === "attach" && state.uploading;
          const displayLabel = id === "attach" && !onAttachDirectories ? mediaMessages.attach : label;
          return <div key={id} data-file-drop={id} aria-disabled={disabled || undefined}
            className={cn("type-caption", styles.dropTarget,
              disabled ? styles.dropTargetDisabled : fileDrag === id ? styles.dropTargetActive : styles.dropTargetIdle)}>
            <Icon size={16} className={styles.dropTargetContent} aria-hidden />
            <span className={styles.dropTargetContent}>{i18n.text(displayLabel)}</span>
          </div>;
        })}
      </div>
      : <div className={cn("type-caption", styles.dropOverlaySingle)}>
        <Paperclip size={16} />{i18n.text(mediaMessages.attach)}
      </div>)}
  </InputGroup>
</form>;
}
