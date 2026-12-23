import { AgentInputMessage, displayInputParts, Execution, inputFileName, type AgentMessageSender } from "@asterism-app/builtin-api/contracts";
import type { ModelLiveBlock, RecordQuery, SessionSnapshot } from "@asterism-app/sdk/contracts";
import type { RecordRead } from "../../shared/record-reading.ts";
import { savedTimelineBlock, timelineKey } from "../conversation/timeline.ts";
import { turnStartRead } from "../input-message.ts";

export interface IslandInput { id: string; sender: AgentMessageSender; text: string; files: string[] }
interface Reply { identity: string; text: string; streaming: boolean }
interface Turn { input: IslandInput; reply: Reply | null }
interface Position { input: string | undefined; execution: string | undefined }
export interface TurnCache { current: (Position & { turn: Turn }) | null }

/** Only immutable inputs and non-operation blocks contribute to the message pair. */
export function islandPosition(records: Pick<SessionSnapshot["records"], "index">, source: string): Position {
  const latest = (contract: string) => records.index({
    scope: "timeline", source, group: null, contracts: [contract], edge: "last",
  })[0]?.id;
  return { input: latest(AgentInputMessage.id), execution: latest(Execution.id) };
}

/** The start may precede both a steer and the conversation's reading window. */
function* readInput(source: string): RecordRead<IslandInput | null> {
  const start = yield* turnStartRead(source);
  const message = start && AgentInputMessage.decode(start);
  if (message?.status !== "known") return null;
  const parts = displayInputParts(message.data);
  return {
    id: message.record.id, sender: message.data.sender,
    text: parts.flatMap(part => part.kind === "text" ? [part.text] : []).join("\n\n"),
    files: parts.flatMap(part => part.kind === "text" ? [] : [inputFileName(part)]),
  };
}

function* readReply(source: string, from: string, previous: TurnCache["current"]): RecordRead<Reply | null> {
  const page = { scope: "timeline", source, group: null, contracts: [Execution.id], from, edge: "last", limit: 8 } satisfies RecordQuery;
  let before: string | undefined;
  for (;;) {
    const records = yield { ...page, before };
    for (let index = records.length - 1; index >= 0; index--) {
      const record = records[index]!;
      // Reaching the cached tip proves this is the same immutable prefix, including after a branch change.
      if (record.id === previous?.execution) return previous.turn.reply;
      const execution = Execution.decode(record);
      if (execution?.status !== "known") continue;
      const block = execution.data.block;
      if (block.kind === "text" && block.text.trim()) {
        return { identity: timelineKey(savedTimelineBlock(record, block)), text: block.text, streaming: false };
      }
    }
    if (records.length < page.limit) return null;
    before = records[0]!.id;
  }
}

/** Retain just the display projection, not the record bodies or a whole session snapshot. */
export function* islandTurnRead(source: string, position: Position, cache: TurnCache): RecordRead<Turn | null> {
  if (!position.input) return null;
  const previous = cache.current;
  const input = previous?.input === position.input ? previous.turn.input : yield* readInput(source);
  if (!input) return null;
  const prefix = previous?.turn.input.id === input.id ? previous : null;
  const turn = prefix && prefix.execution === position.execution ? prefix.turn
    : { input, reply: yield* readReply(source, input.id, prefix) };
  cache.current = { ...position, turn };
  return turn;
}

/** Whitespace alone does not replace visible text. Saved content wins the same-block handoff. */
export function islandReply(saved: Reply | null, live: readonly ModelLiveBlock[]): Reply | null {
  const block = live.findLast(item => item.kind === "text" && item.text.trim());
  if (block?.kind !== "text") return saved;
  const identity = timelineKey(block);
  return identity === saved?.identity ? saved : { identity, text: block.text, streaming: block.endedAt === null };
}
