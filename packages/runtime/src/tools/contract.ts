import type { z } from "zod";
import type { Json, ToolModelOutput } from "@asterism-app/sdk/contracts";
import type { ToolInvocationInfo } from "@asterism-app/sdk/contracts";
import type { ToolContract, ToolInput } from "@asterism-app/sdk/contracts";
import type { ContractReference } from "@asterism-app/sdk/contracts";
import type { FoldedObject } from "../session/fold.ts";
import type { UsageSubjectRecord } from "../telemetry/types.ts";
import type { ContentLease } from "../runtime/content-store.ts";
import type { ToolCaller } from "@asterism-app/sdk/runtime";

export type { CallResult } from "@asterism-app/sdk/runtime";
import type { CallResult } from "@asterism-app/sdk/runtime";
export type PreparedResult = CallResult & ToolInvocationInfo;
export interface Invocation extends ToolInvocationInfo {
  requiresNotice?: boolean;
  requiresInteraction?: boolean;
  /** Composite host operations such as resource_script may carry confirmed child reports even when the outer call fails or is cancelled. */
  allowTerminalReports?: boolean;
  effect: "read" | "write";
  execution: "parallel" | "sequential";
  /** usage receives subjects the implementation declares while it runs; the dispatcher records them with the settled call. */
  execute(signal: AbortSignal, publish?: (data: Json) => void, handover?: ContentLease, usage?: (subject: UsageSubjectRecord) => void): Promise<CallResult>;
  toModel?: (data: Json) => ToolModelOutput;
}
/** Host catalogs retain execution interfaces adapted from SDK contributions. */
export interface ToolImplementation {
  reference: ContractReference;
  resourceKind: string;
  tool: ToolContract;
  effect: "read" | "write";
  targetSchema?: z.ZodType<ToolInput>;
  inputGuidelines?: readonly string[];
  resultSchema: z.ZodType<Json>;
  capture?(resource: FoldedObject, caller: ToolCaller): ToolImplementation;
  prepare(resource: FoldedObject, target: Json, args: Json, caller: ToolCaller, interactive?: boolean): Invocation | PreparedResult;
}
