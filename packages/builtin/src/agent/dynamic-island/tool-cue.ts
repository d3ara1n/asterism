import type { ModelLiveBlock } from "@asterism-app/sdk/contracts";
import type { RendererTools } from "@asterism-app/sdk/renderer";
import type { RecentTool } from "../feedback.ts";
import { timelineKey } from "../conversation/timeline.ts";

export interface ToolCue {
  call: string;
  label: string;
  icon: ReturnType<RendererTools["icon"]>;
}

/** Dispatch names are protocol identifiers, not activity labels. An incomplete
 * invocation without a resolved implementation yields to the previous activity. */
export function toolCue(block: Extract<ModelLiveBlock, { kind: "toolcall" }> | RecentTool,
  tools: Pick<RendererTools, "label" | "icon">, fallback: string): ToolCue | null {
  const implementation = "state" in block ? block.invocation?.implementation?.id ?? null : block.implementation;
  const label = tools.label(block.name, implementation);
  if (!label && "state" in block && block.state !== "executing") return null;
  return { call: timelineKey(block), label: label ?? fallback, icon: tools.icon(block.name, implementation) };
}

export interface ToolDisplay {
  run: number;
  cue: ToolCue;
  holding: boolean;
}

/** Hold one visible call, not a queue. A null run interrupts presentation immediately.
 * Completing a call or refreshing its label must not restart its visual beat. */
export function toolDisplay(previous: ToolDisplay | null, run: number | null, cue: ToolCue | null): ToolDisplay | null {
  if (run === null) return null;
  if (previous?.run === run) {
    if (cue?.call === previous.cue.call) return previous;
    if (previous.holding) return previous;
  }
  return cue && { run, cue, holding: true };
}
