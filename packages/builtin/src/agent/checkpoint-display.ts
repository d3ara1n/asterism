import type { CheckpointContent } from "@asterism-app/builtin-api/contracts";

/** Only readable content and model identity belong in history views and Peek. */
export function checkpointDisplay({ content, model }: { content: CheckpointContent; model: string }) {
  if (content.kind === "summary") return content;
  return { kind: content.kind, protocol: content.protocol, model, text: content.text?.trim() ? content.text : undefined };
}
export type CheckpointDisplay = ReturnType<typeof checkpointDisplay>;
