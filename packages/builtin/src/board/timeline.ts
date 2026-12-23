import { agentUrl, referenceMarkdown, type Decoded, type Json, type SessionSnapshot } from "@asterism-app/sdk/contracts";
import { resourceEventText } from "@asterism-app/builtin-api/contracts";
import { BoardChanged } from "./contract.ts";
import { applyBoardOp, cloneBoardState, type BoardNotificationItem } from "./engine.ts";
import { emptyBoardState, formatBoardActorLabel, type BoardActor, type BoardState } from "./model.ts";

export const BOARD_SNAPSHOT_INTERVAL = 24;

export interface FoldedBoard {
  readonly state: BoardState;
  readonly deltaChain: number;
  readonly latestRecordId: string | null;
}

type DecodedBoardChange = Decoded<typeof BoardChanged.schema._output>;

interface CachedFold {
  readonly tipId: string;
  readonly baseGoal: string | null;
  readonly folded: FoldedBoard | null;
}

const CACHE_LIMIT = 128;
const foldedCache = new Map<string, CachedFold>();

function cloneFolded(folded: FoldedBoard | null): FoldedBoard | null {
  return folded ? { ...folded, state: cloneBoardState(folded.state) } : null;
}

function remember(key: string, entry: CachedFold): FoldedBoard | null {
  foldedCache.delete(key);
  if (foldedCache.size >= CACHE_LIMIT) {
    const oldest = foldedCache.keys().next().value;
    if (oldest !== undefined) foldedCache.delete(oldest);
  }
  foldedCache.set(key, entry);
  return cloneFolded(entry.folded);
}

function replay(records: readonly DecodedBoardChange[], startIndex: number, baseState: BoardState, tipId: string | null): FoldedBoard | null {
  let state = cloneBoardState(baseState);
  let deltaChain = 0;
  for (let i = startIndex; i < records.length; i++) {
    const entry = records[i]!;
    if (entry.status !== "known") return null;
    if (entry.data.kind === "snapshot") {
      state = cloneBoardState(entry.data.state);
      deltaChain = 0;
    } else {
      for (const op of entry.data.ops) {
        state = applyBoardOp(state, op);
      }
      state = {
        ...state,
        nextGroupSeq: Math.max(state.nextGroupSeq, entry.data.nextGroupSeq),
        nextTaskSeq: Math.max(state.nextTaskSeq, entry.data.nextTaskSeq),
      };
      deltaChain++;
    }
  }
  return { state, deltaChain, latestRecordId: tipId };
}

function lastSnapshot(records: readonly DecodedBoardChange[]): { index: number; state: BoardState } | null {
  for (let i = records.length - 1; i >= 0; i--) {
    const entry = records[i]!;
    if (entry.status === "known" && entry.data.kind === "snapshot") {
      return { index: i, state: entry.data.state };
    }
  }
  return null;
}

/**
 * Reconstruct a Board's state at the snapshot's timeline cursor from timeline-scoped BoardChanged records.
 * Returns null if any BoardChanged record on the active path cannot be decoded.
 */
export function foldBoardState(baseGoal: string | null, snapshot: SessionSnapshot, boardId: string): FoldedBoard | null {
  const index = snapshot.records.index({ scope: "timeline", source: boardId, contracts: [BoardChanged.id] });
  if (!index.length) {
    return { state: emptyBoardState(baseGoal), deltaChain: 0, latestRecordId: null };
  }

  const tipId = index.at(-1)!.id;
  const cacheKey = `${snapshot.id}:${boardId}`;
  const cached = foldedCache.get(cacheKey);
  if (cached !== undefined && cached.tipId === tipId && cached.baseGoal === baseGoal) {
    foldedCache.delete(cacheKey);
    foldedCache.set(cacheKey, cached);
    return cloneFolded(cached.folded);
  }

  const windowLimit = BOARD_SNAPSHOT_INTERVAL + 1;
  const tail = snapshot.records.query(BoardChanged, {
    scope: "timeline", source: boardId, edge: "last", limit: windowLimit,
  });
  const tailAnchor = lastSnapshot(tail);
  if (tailAnchor) {
    return remember(cacheKey, { tipId, baseGoal, folded: replay(tail, tailAnchor.index + 1, tailAnchor.state, tipId) });
  }
  if (tail.length === index.length) {
    return remember(cacheKey, { tipId, baseGoal, folded: replay(tail, 0, emptyBoardState(baseGoal), tipId) });
  }

  const all = snapshot.records.query(BoardChanged, { scope: "timeline", source: boardId });
  const anchor = lastSnapshot(all);
  if (anchor) {
    return remember(cacheKey, { tipId, baseGoal, folded: replay(all, anchor.index + 1, anchor.state, tipId) });
  }
  return remember(cacheKey, { tipId, baseGoal, folded: replay(all, 0, emptyBoardState(baseGoal), tipId) });
}

function eventHeadline(item: BoardNotificationItem): string {
  switch (item.event) {
    case "board.assigned":
      return `Assigned **${item.taskId}** (${item.taskTitle}) [${item.status}]`;
    case "board.unblocked":
      return `Unblocked **${item.taskId}** (${item.taskTitle}) — now ready`;
    case "board.review_requested":
      return `Review requested for **${item.taskId}** (${item.taskTitle})`;
    case "board.refine_requested":
      return `Refine requested for **${item.taskId}** (${item.taskTitle}) [R${item.revision} → ${item.status}]`;
    case "board.mentioned":
      return `Mentioned on **${item.taskId}** (${item.taskTitle}) [${item.status}]`;
  }
}

export function formatBoardNotification(input: {
  boardId: string;
  boardTitle: string;
  actor: BoardActor;
  items: readonly BoardNotificationItem[];
}): string {
  const from = input.actor.kind === "agent"
    ? referenceMarkdown(input.actor.title, agentUrl(input.actor.title))
    : formatBoardActorLabel(input.actor);
  const actorMeta: Json = input.actor.kind === "user"
    ? "user"
    : { kind: input.actor.kind, title: input.actor.title };

  const primaryEvent = input.items.length === 1 ? input.items[0]!.event : "board.batch";
  const meta: Record<string, Json> = {
    event: primaryEvent,
    board: input.boardId,
    actor: actorMeta,
    tasks: input.items.map(item => item.taskId),
  };

  const lines: string[] = [];
  if (input.items.length === 1) {
    const item = input.items[0]!;
    lines.push(`${from} — ${eventHeadline(item)} on **${input.boardTitle}**`);
    if (item.detail) lines.push("", item.detail);
  } else {
    lines.push(`${from} updated **${input.boardTitle}** (${input.items.length} items for you):`);
    for (const item of input.items) {
      lines.push(`- ${eventHeadline(item)}${item.detail ? `: ${item.detail.split(/\r?\n/u)[0]}` : ""}`);
    }
  }

  return resourceEventText(meta, lines.join("\n"));
}
