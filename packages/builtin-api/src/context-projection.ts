import { defineTransformerContract, type ModelItem } from "@asterism-app/sdk/contracts";
import { builtin } from "./identity.ts";

/** Provenance accompanies the projection; it is not model content or a writable timeline address. */
export interface AgentContextItem {
  readonly item: ModelItem;
  readonly origin?: {
    readonly recordId: string;
    /** Original part index for each current part, or null for a synthetic or replaced part. */
    readonly parts: readonly (number | null)[];
  };
}
export interface AgentContextUnit {
  /** Append sequence of the turn's starting record; zero before the first recorded turn. */
  readonly turn: number;
  /** Tool calls and their results travel together in one unit. */
  readonly items: readonly AgentContextItem[];
}
export interface AgentContextRequest {
  readonly sessionId: string;
  /** Conversation identity within the session, independent of the resource that supplies access. */
  readonly timelineId: string;
  /** Starting sequence of the current turn, or a proposed boundary during admission. */
  readonly turn: number;
}
interface ProjectionStage {
  transform(projection: readonly AgentContextUnit[], request: AgentContextRequest): readonly AgentContextUnit[];
}
export const AgentContextProjection = defineTransformerContract<ProjectionStage>(builtin.name("agent.context-projection"));
