import { useState } from "react";
import type { z } from "zod";
import { FolderKanban } from "lucide-react";
import { cardRenderer, creationEntry, recordRenderer, useI18n, type CreationInputProps, type RendererModule } from "@asterism-app/sdk/renderer";
import { TextField } from "@asterism-app/ui/configuration-forms";
import { CreationForm } from "../shared/creation-form";
import { boardCard as appearance } from "../shared/card-appearance";
import { boardMessages as messages } from "../messages/board";
import { Board, BoardChanged, BoardView, CreateBoard, ListBoardReferenceItems, ReadBoardState, boardCreateSchema } from "./contract";
import { boardItemLocation, parseBoardItemLocation } from "./model";
import { BoardCard, BoardHeader } from "./BoardCard";
import { BoardTaskIsland } from "./BoardTaskIsland";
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
    async open(location, { resource, calls, island, origin, focus, invoke, subscribe }) {
      const taskId = parseBoardItemLocation(location);
      if (!taskId) return false;
      const task = await calls.invoke(ReadBoardState, {}, { object: resource })
        .then(result => result.state.tasks.find(item => item.id === taskId) ?? null, () => null);
      const label = task ? `${task.id} · ${task.title}` : taskId;
      return island.open({
        key: `board-task:${resource.sessionId}:${resource.id}:${taskId}`,
        label,
        icon: <FolderKanban className="size-4" />,
        size: "content",
        origin,
        render: () => <BoardTaskIsland resource={resource} taskId={taskId} invoke={invoke} subscribe={subscribe} />,
      }, { focus });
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
