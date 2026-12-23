import type { ModelLiveBlock } from "@asterism-app/sdk/contracts";
import type { RendererTools, ToolView } from "@asterism-app/sdk/renderer";
import { noticeQuestions } from "../../questions/preview";
import { toolCallState } from "../conversation/tool-state";

export interface Interaction {
  id: string;
  view: ToolView;
  question?: string;
}

/** Preserve observed arrival order. When opening onto simultaneous waits, use
 * notice/start time, with response order breaking ties. Never retain old views. */
export function interactions(blocks: readonly ModelLiveBlock[], tools: Pick<RendererTools, "resolve">, order: readonly string[]) {
  const pending = new Map<string, Interaction & { since: number }>();
  for (const block of blocks) {
    if (block.kind !== "toolcall" || block.state !== "executing") continue;
    const view = tools.resolve(toolCallState(block).props);
    if (!(view.attention ?? (block.noticeAt !== undefined))) continue;
    const id = block.id;
    pending.set(id, { id, view, question: noticeQuestions(block)[0], since: block.noticeAt ?? block.invocation?.startedAt ?? Infinity });
  }
  const queue: Interaction[] = [];
  for (const id of order) {
    const item = pending.get(id);
    if (item) queue.push(item);
    pending.delete(id);
  }
  return queue.concat([...pending.values()].sort((a, b) => a.since - b.since));
}
