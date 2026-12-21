import type { ModelRunEvent, SessionSnapshot } from "@asterism-app/sdk/contracts";
import type { ObjectExecutor } from "@asterism-app/sdk/runtime";
import { ContextCheckpoint, ContextPruning, Execution, ToolExecution, type AgentResponseBlock } from "@asterism-app/builtin-api/contracts";
import type { AgentContext, CheckpointSelection } from "./context-projection.ts";
import type { MaintenanceResult } from "./context-maintenance.ts";
import { projectAgentContext } from "./projection.ts";
import { turnStartRead } from "./input-message.ts";
import { readRecords } from "../shared/record-reading.ts";

export type AgentToolBlock = Extract<AgentResponseBlock, { kind: "toolcall" }>;
export interface TimelineRead {
  context: AgentContext;
  parentId: string | null;
  /** The turn may have started before the retained interval. Only transforms need it. */
  initialTurn(): number;
}

/** The container delivers inputs; the Agent records its responses and maintenance decisions here. */
export interface AgentTimeline {
  snapshot(selection?: CheckpointSelection): TimelineRead;
  append(block: AgentResponseBlock): void;
  beginTool(block: AgentToolBlock): (finished: AgentToolBlock) => void;
  maintain(result: MaintenanceResult): void;
}

/** One response owns the pairing between submitted calls and their completion sinks. */
export function responseRecorder(timeline: AgentTimeline) {
  const pending = new Map<string, (finished: AgentToolBlock) => void>();
  return (event: ModelRunEvent) => {
    if (event.type === "progress" || event.type === "diagnostic") return;
    const { phantom } = event.block;
    if (phantom === undefined) throw new Error("An Agent response must select its context before publication.");
    if (event.type === "block") timeline.append({ ...event.block, phantom });
    else if (event.type === "tool.begin") pending.set(event.block.callId, timeline.beginTool({ ...event.block, phantom }));
    else {
      const finish = pending.get(event.block.callId);
      if (!finish) throw new Error("The Agent tool result has no pending call in this response.");
      pending.delete(event.block.callId);
      finish({ ...event.block, phantom });
    }
  };
}

/** Reads use the captured path. Appends and operation completions use the live session writer. */
export function sessionTimeline(object: ObjectExecutor, session: SessionSnapshot): AgentTimeline {
  const id = object.ref.id;
  return {
    snapshot(selection) {
      const context = projectAgentContext(session, id, selection);
      return {
        context, parentId: session.position.nodeId,
        initialTurn() {
          const first = context.path[0];
          return first ? readRecords(turnStartRead(id, first.id), session.records.all)?.sequence ?? 0 : 0;
        },
      };
    },
    append(block) {
      object.commit(writer => { writer.append(Execution, { type: "block", block }); });
    },
    beginTool(block) {
      let recordId: string;
      object.commit(writer => { recordId = writer.begin(ToolExecution, block); });
      return finished => object.commit(writer => { writer.complete(ToolExecution, recordId, finished.outcome!); });
    },
    maintain(result) {
      object.commit(writer => {
        if (result.type === "pruning") {
          const { type, ...data } = result;
          writer.append(ContextPruning, data);
        } else {
          const { type, ...data } = result;
          writer.append(ContextCheckpoint, data);
        }
      });
    },
  };
}
