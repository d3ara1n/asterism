import { ScrollArea } from "@asterism-app/ui/ui/scroll-area";
import { useI18n, creationEntry, cardRenderer, recordRenderer, toolRenderer, CardHeader, type RendererModule } from "@asterism-app/sdk/renderer";
import { FileText, FilePenLine, FilePlus2, Replace, TextSearch } from "lucide-react";

import { Markdown } from "@asterism-app/ui/markdown";
import { commonMessages } from "../messages/common";
import { textMessages } from "../messages/text";
import { filesystemMessages } from "../messages/filesystem";
import { prepareCodeView } from "@asterism-app/ui/code-view";
import { textReadViews, textWriteViews, textEditViews, textReplaceViews } from "../text-view";
import { Note, CreateNote, NoteChanged, NoteView, NoteRead, NoteGrep, NoteEdit, NoteWrite, NoteReplace, ReadNoteText } from "./contract";
import { noteGrepViews } from "./search-view";
import { NoteInput } from "./creation";
import { NoteActions } from "./NoteActions";
import { openNoteEditor } from "./open-note";
import { SkillReferences } from "../skills/references";

import { noteCard as appearance } from "../shared/card-appearance.ts";

export default {
  prepare: prepareCodeView,
  resources: [{
    kind: Note.kind,
    label: commonMessages.kindNote,
    icon: <FileText className="size-4" />,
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
    Body: ({ data }) => { const i18n = useI18n(); return <ScrollArea className="min-h-0 flex-1" viewportClassName="select-text" contentClassName="p-3">
      {data.text !== null ? <SkillReferences><Markdown>{data.text}</Markdown></SkillReferences>
        : <p className="type-body text-muted-foreground">{i18n.formatMessage(textMessages.contentUnavailable)}</p>}
    </ScrollArea>; },
  })],
  tools: [
    toolRenderer(NoteGrep, {
      label: filesystemMessages.toolDirectoryGrep, icon: <TextSearch className="size-3.5" />,
      ...noteGrepViews,
    }),
    toolRenderer(NoteRead, {
      label: textMessages.toolTextRead, icon: <FileText className="size-3.5" />,
      ...textReadViews,
    }),
    toolRenderer(NoteEdit, {
      label: textMessages.toolTextEdit, icon: <FilePenLine className="size-3.5" />,
      ...textEditViews,
    }),
    toolRenderer(NoteReplace, {
      label: textMessages.toolTextReplace, icon: <Replace className="size-3.5" />,
      ...textReplaceViews,
    }),
    toolRenderer(NoteWrite, {
      label: textMessages.toolTextWrite, icon: <FilePlus2 className="size-3.5" />,
      ...textWriteViews,
    }),
  ],
  creations: [creationEntry(CreateNote, { id: "asterism.builtin/note.blank", label: commonMessages.kindNote, icon: <FileText className="size-4" />, group: "resources", InputView: NoteInput,
    triggers: { menu: {}, drop: { accepts: { text: true }, toInput: item => item.kind === "text" ? { title: item.text.split("\n")[0]!.trim().slice(0, 160) || "Untitled note", content: item.text.slice(0, 100_000) } : null } } })],
  records: [
    recordRenderer(NoteChanged, {
      icon: <FilePenLine className="size-4" />,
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
