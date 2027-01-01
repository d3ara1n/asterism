import { useCallback } from "react";
import { ScrollArea, Markdown, cn, prepareCodeView } from "@asterism-app/sdk/ui";
import { useI18n, creationEntry, cardRenderer, recordRenderer, toolRenderer, CardHeader, type RendererModule } from "@asterism-app/sdk/renderer";
import { FileText, FilePenLine, FilePlus2, Replace, TextSearch } from "lucide-react";

import { commonMessages } from "../messages/common";
import { textMessages } from "../messages/text";
import { filesystemMessages } from "../messages/filesystem";
import { textReadViews, textWriteViews, textEditViews, textReplaceViews } from "../text-view";
import { Note, CreateNote, NoteChanged, NoteView, NoteRead, NoteGrep, NoteEdit, NoteWrite, NoteReplace, ReadNoteText } from "./contract";
import { noteGrepViews } from "./search-view";
import { NoteInput } from "./creation";
import { NoteActions } from "./NoteActions";
import { openNoteEditor } from "./open-note";
import { SkillReferences } from "../skills/references";

import { noteCard as appearance } from "../shared/card-appearance.ts";
import { usePresentedObservation } from "../shared/history-observation";
import styles from "./notes.module.css";

import sharedStyles from "../shared/shared.module.css";

/** Only the preview follows presentation. The header and editor always observe the saved note. */
function NoteBody({ data }: { data: { text: string | null } }) {
  const i18n = useI18n();
  const preview = usePresentedObservation<typeof data>(useCallback(previous =>
    previous?.text === data.text ? previous : data, [data]));
  if (!preview) return null;
  return <ScrollArea className={sharedStyles.fillY} viewportClassName={styles.bodyViewport} contentClassName={styles.bodyContent}>
    {preview.text !== null ? <SkillReferences><Markdown>{preview.text}</Markdown></SkillReferences>
      : <p className={cn("type-body", sharedStyles.muted)}>{i18n.formatMessage(textMessages.contentUnavailable)}</p>}
  </ScrollArea>;
}

export default {
  prepare: prepareCodeView,
  resources: [{
    kind: Note.kind,
    label: commonMessages.kindNote,
    icon: <FileText size={16} />,
    card: appearance,
    async open(location, { resource, calls, island, origin, fragment, focus, subscribe }) {
      if (location !== "") return false;
      const title = await calls.invoke(ReadNoteText, {}, { object: resource }).then(result => result.title, () => undefined);
      return openNoteEditor(resource, island, { title, origin, fragment, focus, subscribe });
    },
  }],
  cards: [cardRenderer(NoteView, {
    ...appearance,
    Header: ({ data }) => <CardHeader actions={<NoteActions data={data} />} />,
    Body: NoteBody,
  })],
  tools: [
    toolRenderer(NoteGrep, {
      label: filesystemMessages.toolDirectoryGrep, icon: <TextSearch size={14} />,
      ...noteGrepViews,
    }),
    toolRenderer(NoteRead, {
      label: textMessages.toolTextRead, icon: <FileText size={14} />,
      ...textReadViews,
    }),
    toolRenderer(NoteEdit, {
      label: textMessages.toolTextEdit, icon: <FilePenLine size={14} />,
      ...textEditViews,
    }),
    toolRenderer(NoteReplace, {
      label: textMessages.toolTextReplace, icon: <Replace size={14} />,
      ...textReplaceViews,
    }),
    toolRenderer(NoteWrite, {
      label: textMessages.toolTextWrite, icon: <FilePlus2 size={14} />,
      ...textWriteViews,
    }),
  ],
  creations: [creationEntry(CreateNote, { id: "asterism.builtin/note.blank", label: commonMessages.kindNote, icon: <FileText size={16} />, group: "resources", InputView: NoteInput,
    triggers: { menu: {}, drop: { accepts: { text: true }, toInput: item => item.kind === "text" ? { title: item.text.split("\n")[0]!.trim().slice(0, 160) || "Untitled note", content: item.text.slice(0, 100_000) } : null } } })],
  records: [
    recordRenderer(NoteChanged, {
      icon: <FilePenLine size={16} />,
      title: () => textMessages.noteUpdatedRecord,
      detail: data => {
        if (data.kind === "snapshot") {
          return data.text.split(/\r?\n/u).find(line => line.trim().length > 0)?.trim() || undefined;
        }
        let added = 0, removed = 0;
        for (const [, del, ins] of data.ops) { removed += del; added += ins.length; }
        return `+${added} -${removed}`;
      },
      copyText: data => data.kind === "snapshot" ? data.text : undefined,
    }),
  ],
} satisfies RendererModule;
