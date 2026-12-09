import { useEffect, useRef, useState } from "react";
import { useI18n, useRendererCalls, useRendererIsland, useRendererObject } from "@asterism-app/sdk/renderer";
import { Copy, FilePenLine } from "lucide-react";
import { toast } from "sonner";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { StatefulIconButton } from "@asterism-app/ui/ui/stateful-button";
import { failureDisplay } from "@asterism-app/ui/error-display";
import { textMessages } from "../messages/text";
import { ReadNoteText, SaveNoteText } from "./contract";
import { mountNoteObserver, noteSyncFingerprint, updateNoteObserver } from "./editor-sync";
import { openNoteEditor } from "./open-note";

export function NoteActions({ data }: { data: { text: string | null } }) {
  const i18n = useI18n();
  const object = useRendererObject();
  const { ref: resource } = object;
  const calls = useRendererCalls();
  const island = useRendererIsland();
  const [copying, setCopying] = useState(false);
  const [opening, setOpening] = useState(false);
  const pending = useRef(false);
  const fingerprint = noteSyncFingerprint(object.session.snapshot(), resource.id, data.text);
  const fingerprintRef = useRef(fingerprint);
  fingerprintRef.current = fingerprint;
  useEffect(() => mountNoteObserver(resource, fingerprintRef.current), [resource.sessionId, resource.id]);
  useEffect(() => { updateNoteObserver(resource, fingerprint); }, [resource.sessionId, resource.id, fingerprint]);
  const edit = async (origin: HTMLElement) => {
    if (pending.current) return;
    pending.current = true;
    setOpening(true);
    try {
      const { title } = await calls.invoke(ReadNoteText, {}, { object: resource });
      await openNoteEditor(resource, island, {
        title,
        origin,
        save: next => object.invoke(SaveNoteText, { text: next }),
        subscribe: object.session.subscribe,
      });
    } catch (error) {
      console.error("Note editor could not be opened.", error);
      toast.error(i18n.text(failureDisplay(error, textMessages.noteOpenFailed)));
    } finally {
      pending.current = false;
      setOpening(false);
    }
  };
  const copy = async () => {
    if (data.text === null || copying) return;
    setCopying(true);
    try {
      await navigator.clipboard.writeText(data.text);
      toast.success(i18n.text(textMessages.noteCopied));
    } catch (error) {
      console.error("Note could not be copied.", error);
      toast.error(i18n.text(textMessages.noteCopyFailed));
    } finally {
      setCopying(false);
    }
  };
  return <>
    <StatefulIconButton label={i18n.text(textMessages.editNote)}
      busy={opening} disabled={data.text === null} onClick={event => { void edit(event.currentTarget); }}>
      <FilePenLine />
    </StatefulIconButton>
    <IconButton label={i18n.text(textMessages.copyNoteMarkdown)}
      disabled={data.text === null || copying} onClick={() => { void copy(); }}>
      <Copy />
    </IconButton>
  </>;
}
