/** Slot ownership lasts through cleanup. Reducing the limit never preempts existing runs. */
export class RunQueue {
  private readonly waiting = new Set<string>();
  private readonly active = new Map<string, AbortController>();

  get queued() { return this.waiting; }
  get running() { return this.active.size; }

  enqueue(id: string) { this.waiting.add(id); }

  take(limit: number) {
    if (this.active.size >= limit) return;
    const id = this.waiting.values().next().value;
    if (id === undefined) return;
    this.waiting.delete(id);
    const controller = new AbortController();
    this.active.set(id, controller);
    return { id, signal: controller.signal };
  }

  cancel(id: string) {
    if (this.waiting.delete(id)) return "queued";
    const active = this.active.get(id);
    if (!active) return "missing";
    active.abort();
    return "running";
  }

  release(id: string) { this.active.delete(id); }
}
