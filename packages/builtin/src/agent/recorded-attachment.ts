import { AgentInputMessage, decodeExecution, Execution, ToolExecution } from "@asterism-app/builtin-api/contracts";
import type { ModelFilePart, SessionView } from "@asterism-app/sdk/contracts";

export type AttachmentPosition = { record: number; part: number };
export type RecordedAttachment = AttachmentPosition & { attachment: ModelFilePart };

/** Sequence counts every session entry, including records outside this Agent's current path. */
export function recordedAttachment({ records }: Pick<SessionView, "records">, source: string,
  { record, part }: AttachmentPosition): ModelFilePart | null {
  const entry = records.index({ scope: "timeline", source, group: null,
    contracts: [AgentInputMessage.id, Execution.id, ToolExecution.id] }).find(info => info.sequence === record);
  if (!entry) return null;
  const [body] = records.all({ scope: "timeline", ids: [entry.id] });
  if (!body) return null;
  const input = AgentInputMessage.decode(body);
  const execution = decodeExecution(body);
  const block = execution?.status === "known" ? execution.data.block : null;
  const parts = input?.status === "known" ? input.data.parts : block?.kind === "toolcall" ? block.outcome?.model : null;
  const file = parts?.[part - 1];
  return file?.kind === "file" ? file : null;
}
