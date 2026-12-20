import { ResourceAttached, ResourceDetached, resourceLinkNotice, type ResourceSnapshot } from "@asterism-app/sdk/contracts";
import type { AgentResponseBlock, ExecutionEntry, TimelineEntry } from "@asterism-app/builtin-api/contracts";
import { acceptsCheckpoint, projectTimeline, validateContextBoundary, type CheckpointSelection } from "../agent/context-projection.ts";
import type { AgentTimeline, AgentToolBlock } from "../agent/timeline.ts";
import type { MaintenanceResult } from "../agent/context-maintenance.ts";

type Link = { id: string; kind: string; title: string };

/** A single linear conversation. The activity log and this history share finalized response blocks. */
export class MemoryTimeline implements AgentTimeline {
  private readonly entries: TimelineEntry[] = [];
  /** Ordered activity view, sharing each block with its timeline entry. */
  readonly blocks: AgentResponseBlock[] = [];
  private links?: Map<string, Link>;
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
    const current = new Map(resources.map(({ ref, title }) => [ref.id, { id: ref.id, kind: ref.kind, title }]));
    const notices: string[] = [];
    if (this.links) {
      for (const [id, link] of this.links) if (!current.has(id)) notices.push(resourceLinkNotice(ResourceDetached, link));
      for (const [id, link] of current) if (!this.links.has(id)) notices.push(resourceLinkNotice(ResourceAttached, link));
    }
    this.links = current;
    for (const text of notices) this.entries.push({ ...this.position(), kind: "context", text });
    return notices;
  }

  private execution(block: AgentResponseBlock, submitted: boolean): ExecutionEntry {
    return { kind: "execution", id: `${block.responseId}:${block.ordinal}`, sequence: this.entries.length + 1, block, submitted };
  }

  append(block: AgentResponseBlock) {
    this.entries.push(this.execution(block, false));
    this.blocks.push(block);
  }

  beginTool(block: AgentToolBlock) {
    const pending = this.execution(block, true);
    this.entries.push(pending);
    const index = this.blocks.push(block) - 1;
    return (finished: AgentToolBlock) => {
      this.entries[pending.sequence - 1] = { ...pending, block: finished };
      this.blocks[index] = finished;
    };
  }

  maintain(result: MaintenanceResult) {
    if (result.type === "shake") {
      const { type, ...data } = result;
      this.entries.push({ ...this.position(), kind: "shake", data });
    } else {
      const { type, ...data } = result;
      this.entries.push({ ...this.position(), kind: "checkpoint", data });
    }
  }

  snapshot(selection?: CheckpointSelection) {
    const record = this.entries.findLast(entry => entry.kind === "checkpoint" && acceptsCheckpoint(entry.data.content, selection));
    const checkpoint = record?.kind === "checkpoint"
      ? { record: { id: record.id, sequence: record.sequence }, data: record.data } : null;
    const from = validateContextBoundary(this.entries, checkpoint);
    return { context: projectTimeline({ path: this.entries.slice(from), checkpoint }, this.entries),
      parentId: this.tip, initialTurn: () => this.turn };
  }
}
