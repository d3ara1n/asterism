import type { ResourceSnapshot } from "@asterism-app/sdk/contracts";
import type { AgentResponseBlock, ExecutionEntry, TimelineEntry } from "@asterism-app/builtin-api/contracts";
import { acceptsCheckpoint, projectTimeline, retainedStart, type CheckpointSelection } from "../agent/context-projection.ts";
import type { AgentTimeline, AgentToolBlock } from "../agent/timeline.ts";
import type { MaintenanceResult } from "../agent/context-maintenance.ts";
import { observeTimelineLinks } from "../agent/link-observation.ts";

/** A single linear conversation. The activity log and this history share finalized response blocks. */
export class MemoryTimeline implements AgentTimeline {
  private readonly entries: TimelineEntry[] = [];
  get history(): readonly TimelineEntry[] { return this.entries; }
  private readonly observeLinks = observeTimelineLinks();
  readonly turn: number;

  constructor(task: string, background: string | null) {
    if (background) this.entries.push({ ...this.position(), kind: "background", text: background });
    this.turn = this.entries.length + 1;
    this.input(task, true);
  }

  get tip() { return this.entries.at(-1)!.id; }

  private position() {
    const sequence = this.entries.length + 1;
    return { id: String(sequence), sequence };
  }

  input(text: string, startsTurn = false) {
    this.entries.push({ ...this.position(), kind: "input", data: {
      startsTurn, sender: { kind: "user" }, parts: [{ kind: "text", text }],
    } });
  }

  /** The first capture establishes the environment. Only changes between observations enter history. */
  syncLinks(resources: readonly ResourceSnapshot[]) {
    const notices = this.observeLinks(resources);
    for (const text of notices) this.entries.push({ ...this.position(), kind: "context", text });
    return notices;
  }

  private execution(block: AgentResponseBlock, submitted: boolean): ExecutionEntry {
    return { kind: "execution", id: `${block.responseId}:${block.ordinal}`, sequence: this.entries.length + 1, block, submitted };
  }

  append(block: AgentResponseBlock) {
    this.entries.push(this.execution(block, false));
  }

  beginTool(block: AgentToolBlock) {
    const pending = this.execution(block, true);
    this.entries.push(pending);
    return (finished: AgentToolBlock) => {
      this.entries[pending.sequence - 1] = { ...pending, block: finished };
    };
  }

  maintain(result: MaintenanceResult) {
    if (result.type === "pruning") {
      const { type, ...data } = result;
      this.entries.push({ ...this.position(), kind: "pruning", data });
    } else {
      const { type, ...data } = result;
      this.entries.push({ ...this.position(), kind: "checkpoint", data });
    }
  }

  snapshot(selection?: CheckpointSelection) {
    const record = this.entries.findLast(entry => entry.kind === "checkpoint" && acceptsCheckpoint(entry.data.content, selection));
    const checkpoint = record?.kind === "checkpoint"
      ? { record: { id: record.id, sequence: record.sequence }, data: record.data } : null;
    const from = retainedStart(this.entries, checkpoint);
    return { context: projectTimeline({ path: this.entries.slice(from), checkpoint }, this.entries),
      parentId: this.tip, initialTurn: () => from < this.turn ? 0 : this.turn };
  }
}
