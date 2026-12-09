import { useState } from "react";
import type { z } from "zod";
import { FolderKanban } from "lucide-react";
import { cardRenderer, creationEntry, recordRenderer, useI18n, type CreationInputProps, type RendererModule } from "@asterism-app/sdk/renderer";
import { TextField } from "@asterism-app/ui/configuration-forms";
import { CreationForm } from "../shared/creation-form";
import { boardCard as appearance } from "../shared/card-appearance";
import { boardMessages as messages } from "../messages/board";
import { Board, BoardChanged, BoardView, CreateBoard, ListBoardReferenceItems, boardCreateSchema } from "./contract";
import { boardItemLocation } from "./model";
import { BoardCard, BoardHeader } from "./BoardCard";
import { boardToolRenderers } from "./tool-views";
import { statusLabels } from "./ui";

function BoardInput({ initialInput, busy, resolve, cancel }: CreationInputProps<z.input<typeof boardCreateSchema>>) {
  const i18n = useI18n();
  const [title, setTitle] = useState(initialInput?.title ?? "");
  const [goal, setGoal] = useState(initialInput?.goal ?? "");
  return <CreationForm busy={busy} disabled={false} onCancel={cancel}
    onSubmit={() => resolve({
      ...(title.trim() ? { title: title.trim() } : {}),
      ...(goal.trim() ? { goal: goal.trim() } : {}),
    })}>
    <TextField label={i18n.text(messages.title)} value={title} onChange={setTitle} />
    <TextField label={i18n.text(messages.goal)} value={goal} onChange={setGoal} />
  </CreationForm>;
}

export default {
  resources: [{
    kind: Board.kind,
    label: messages.board,
    icon: <FolderKanban className="size-4" />,
    card: appearance,
    referenceTargets: {
      kind: "list",
      async list({ calls, resource, signal }) {
        const items = await calls.invoke(ListBoardReferenceItems, {}, { object: resource, signal });
        return items.map(item => ({
          label: `${item.id} · ${item.title}`,
          location: boardItemLocation(item.id),
          keywords: [item.id],
          detail: statusLabels[item.status],
        }));
      },
    },
  }],
  cards: [cardRenderer(BoardView, { ...appearance, Body: BoardCard, Header: BoardHeader })],
  creations: [creationEntry(CreateBoard, {
    id: CreateBoard.id,
    label: messages.board,
    icon: <FolderKanban className="size-4" />,
    group: "resources",
    triggers: { menu: {} },
    InputView: BoardInput,
  })],
  records: [
    recordRenderer(BoardChanged, {
      icon: <FolderKanban className="size-4" />,
      title: () => messages.changedRecord,
      detail: data => data.summary,
      copyText: data => data.summary,
    }),
  ],
  tools: boardToolRenderers,
} satisfies RendererModule;
