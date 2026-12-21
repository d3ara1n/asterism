import type { CheckpointContent } from "@asterism-app/builtin-api/contracts";
import { appendFile, mkdir, writeFile } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { dirname, join } from "node:path";
import { contentRefSchema, type ContentRef, type ErrorDetails, type ModelItem, type ModelRunEvent, type LanguageModelTarget, type SystemPrompt } from "@asterism-app/sdk/contracts";
import type { ContentReader } from "@asterism-app/sdk/runtime";
import type { MaintenanceCompletion } from "../agent/maintenance-generation.ts";
import type { DelegationInput, TaskCompletion } from "./contract.ts";

export type AuditEntry =
  | { type: "delegation"; input: DelegationInput }
  | { type: "input"; messages: ModelItem[] }
  | { type: "steering-queued"; message: string }
  | { type: "steering-delivered"; messages: string[] }
  | { type: "resource-links"; notices: string[] }
  | { type: "compression"; status: "completed"; tokensBefore: number; model: string; content: CheckpointContent; completion: MaintenanceCompletion }
  | { type: "pruning"; status: "completed"; tokensBefore: number; model: string; reasons: Record<string, string>; completion: MaintenanceCompletion }
  | { type: "compression" | "pruning"; status: "failed"; tokensBefore: number; model: string; error: ErrorDetails }
  | { type: "request"; index: number; target: LanguageModelTarget; system: SystemPrompt }
  | { type: "execution"; event: ModelRunEvent }
  | { type: "finished"; completion: TaskCompletion };

function attachments(value: unknown, found = new Map<string, ContentRef>()): Map<string, ContentRef> {
  if (!value || typeof value !== "object") return found;
  const reference = contentRefSchema.safeParse(value);
  if (reference.success) found.set(reference.data["$asterism.content"], reference.data);
  else for (const child of Object.values(value)) attachments(child, found);
  return found;
}
// Tool arguments can contain rejected or invented references; only delivered outcomes entered the conversation's content scope.
function delivered(entry: AuditEntry): ContentRef[] {
  if (entry.type !== "execution" || (entry.event.type !== "block" && entry.event.type !== "tool.complete")
    || entry.event.block.kind !== "toolcall" || !entry.event.block.outcome) return [];
  return [...attachments(entry.event.block.outcome).values()];
}

export const subagentAuditFile = (temporaryRoot: string, runId: string) =>
  join(temporaryRoot, runId, "audit.jsonl");

/**
 * Append-only JSONL process record in a temporary directory named by run ID. Writes queue in order, each line before its attachment copies.
 * Normal close awaits the queue; interruption can leave an incomplete line and omit multiple queued entries or copies.
 * Nothing is written for a run that never starts.
 */
export class AuditLog {
  private readonly file: string;
  private readonly files: string;
  private readonly buffered: AuditEntry[] = [];
  private readonly copied = new Set<string>();
  private content: ContentReader | null = null;
  private writing: Promise<void> = Promise.resolve();

  constructor(temporaryRoot: string, runId: string) {
    this.file = subagentAuditFile(temporaryRoot, runId);
    this.files = join(dirname(this.file), "attachments");
  }

  append(entry: AuditEntry): void {
    if (!this.content) { this.buffered.push(structuredClone(entry)); return; }
    this.write(JSON.stringify(entry) + "\n", delivered(entry));
  }
  /** Begin writing with the run's content scope; attachments copy while that scope is open. */
  start(content: ContentReader): void {
    this.content = content;
    this.enqueue(async () => {
      const directory = dirname(this.file);
      await mkdir(dirname(directory), { recursive: true, mode: 0o700 });
      await mkdir(directory, { mode: 0o700 });
      await writeFile(this.file, "", { flag: "wx", mode: 0o600 });
    });
    for (const entry of this.buffered.splice(0)) this.append(entry);
  }
  /** Wait for pending writes; the first write failure is reported here. */
  close(): Promise<void> { return this.writing; }

  private write(line: string, refs: readonly ContentRef[]): void {
    const content = this.content!;
    const copies = refs.filter(ref => !this.copied.has(ref["$asterism.content"]));
    for (const ref of copies) this.copied.add(ref["$asterism.content"]);
    this.enqueue(async () => {
      await appendFile(this.file, line);
      if (copies.length) await mkdir(this.files, { recursive: true });
      for (const ref of copies)
        await pipeline(content.open(ref), createWriteStream(join(this.files, ref["$asterism.content"]), { flags: "wx" }));
    });
  }
  private enqueue(work: () => Promise<void>): void {
    this.writing = this.writing.then(work);
    // The chain is observed by close(); mark it handled so an early failure is not reported as unhandled.
    this.writing.catch(() => {});
  }
}
