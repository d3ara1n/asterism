import type { TimelineItem } from "./timeline";

export type BlockLine = "forming" | "phantom" | "generation-error";

/** Motion marks live tool input. A static dash marks a block excluded from continuation. */
export function blockLine(node: TimelineItem): BlockLine | undefined {
  if (node.kind === "toolcall" && "state" in node && node.state !== "executing") return "forming";
  if ("phantom" in node && node.phantom) return node.generationFailed ? "generation-error" : "phantom";
}
