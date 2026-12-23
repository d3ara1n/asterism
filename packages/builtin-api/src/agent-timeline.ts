import type { ModelInputPart, RecordInfo, ThinkingLevel, ToolCallInput, ToolOutcome } from "@asterism-app/sdk/contracts";
import type { z } from "zod";
import type { AgentInputMessage, AgentResponseBlock, ContextCheckpoint, ContextPruning } from "./records.ts";

/** Positions preserve ordering and request origins without exposing unrelated session records. */
export type TimelinePosition = Pick<RecordInfo, "id" | "sequence">;
export type ExecutionEntry = TimelinePosition & { kind: "execution"; block: AgentResponseBlock; submitted: boolean };
export type TimelineEntry = ExecutionEntry | TimelinePosition & (
  | { kind: "position" }
  | { kind: "input"; data: z.infer<typeof AgentInputMessage.schema> }
  | { kind: "background" | "context"; text: string }
  | { kind: "pruning"; data: z.infer<typeof ContextPruning.schema> }
  | { kind: "checkpoint"; data: z.infer<typeof ContextCheckpoint.schema> }
);

/** One conversation's retained facts before request transforms, in append order. */
export interface AgentTimelineSnapshot {
  readonly path: readonly TimelineEntry[];
  readonly checkpoint: { record: TimelinePosition; data: z.infer<typeof ContextCheckpoint.schema> } | null;
}

export type RecalledExchange = {
  ref: string;
  name: string;
  input: ToolCallInput;
  outcome: ToolOutcome["kind"];
  result: ModelInputPart[];
};

export type AgentIdentity =
  | { readonly kind: "agent" }
  | { readonly kind: "reactor" }
  | { readonly kind: "subagent"; readonly taskId: string };

/** A read handle for the issuing timeline, scoped to the active request and its tool batch. */
export type AgentToolContext = AgentIdentity & {
  /** Identifies the conversation, independently of the resource that supplies access. */
  readonly timelineId: string;
  readonly state: { readonly role: string; readonly model: string; readonly thinking: ThinkingLevel | null };
  /** Current generation's reported input, independent of the pre-generation timeline. */
  readonly contextUsage: { readonly max: number | null; readonly used: number | null };
  readonly timeline: {
    /** A detached snapshot of the selected checkpoint and retained entries for local folds. */
    snapshot(): AgentTimelineSnapshot;
    /** A recorded exchange only when its removal annotation survives in this request. Never executes a tool. */
    recall(ref: string): RecalledExchange | undefined;
  };
};
