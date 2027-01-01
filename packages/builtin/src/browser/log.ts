import type { BrowserLogFrame, ConsoleEntry, NetworkEntry } from "./contract.ts";

export const MAX_LOG_ENTRIES = 200;

export function consoleError(entry: ConsoleEntry): boolean {
  return entry.level === "error" || entry.level === "pageerror";
}

export function networkError(entry: NetworkEntry): boolean {
  return (entry.error !== null && entry.error !== "net::ERR_ABORTED") || (entry.status !== null && entry.status >= 400);
}

/** Page-owned retention is independent of open panels. Inspect and tools can read counts
 * synchronously, even when no viewer has requested a log. */
export class BrowserLog<T extends { id: number }> {
  private readonly buffer: T[] = [];
  private readonly listeners = new Set<(frame: BrowserLogFrame<T>) => void>();
  private errors = 0;

  constructor(private readonly isError: (entry: T) => boolean) {}
  get entries(): readonly T[] { return this.buffer; }
  get errorCount(): number { return this.errors; }

  subscribe(signal: AbortSignal, send: (frame: BrowserLogFrame<T>) => void): void {
    send({ type: "reset", entries: this.buffer.slice() });
    this.listeners.add(send);
    signal.addEventListener("abort", () => this.listeners.delete(send), { once: true });
  }

  append(entry: T): T | undefined {
    const evicted = this.buffer.length === MAX_LOG_ENTRIES ? this.buffer.shift() : undefined;
    if (evicted && this.isError(evicted)) this.errors--;
    this.buffer.push(entry);
    if (this.isError(entry)) this.errors++;
    for (const send of this.listeners) send({ type: "append", entry, evict: !!evicted });
    return evicted;
  }

  update(id: number, change: (entry: T) => T): T | null {
    const index = this.buffer.findIndex(entry => entry.id === id);
    if (index < 0) return null;
    const previous = this.buffer[index]!;
    const entry = change(previous);
    this.buffer[index] = entry;
    this.errors += Number(this.isError(entry)) - Number(this.isError(previous));
    for (const send of this.listeners) send({ type: "update", index, entry });
    return entry;
  }

  clear(): void {
    this.buffer.length = 0;
    this.errors = 0;
    for (const send of this.listeners) send({ type: "reset", entries: [] });
  }
}

/** Apply ordered changes to the panel's private buffer, never to an array already rendered. */
export function applyLogFrame<T>(buffer: T[], frame: BrowserLogFrame<T>): void {
  switch (frame.type) {
    case "reset": buffer.splice(0, buffer.length, ...frame.entries); break;
    case "append":
      if (frame.evict) buffer.shift();
      buffer.push(frame.entry);
      break;
    case "update": buffer[frame.index] = frame.entry; break;
  }
}
