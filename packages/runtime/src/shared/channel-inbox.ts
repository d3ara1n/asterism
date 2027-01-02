import type { ChannelValue } from "@asterism-app/sdk/contracts";

type Listener = (data: ChannelValue) => void;

function deliver(listener: Listener, data: ChannelValue) {
  try { listener(data); } catch (error) { console.error("Channel listener failed.", error); }
}

/** Both channel ends buffer only until the first subscription, not across later gaps in listeners. */
export class ChannelInbox {
  private readonly listeners = new Set<Listener>();
  private readonly pending: ChannelValue[] = [];
  private state: "waiting" | "open" | "closed" = "waiting";

  onMessage(listener: Listener) {
    if (this.state === "closed") return () => {};
    this.listeners.add(listener);
    if (this.state === "waiting") {
      this.state = "open";
      this.drain(listener);
    }
    return () => { this.listeners.delete(listener); };
  }

  receive(data: ChannelValue) {
    if (this.state === "closed") return;
    // Keep the current frame in the queue so a reentrant receive joins the tail.
    this.pending.push(data);
    if (this.state === "open" && this.pending.length === 1) this.drain();
  }

  private drain(first?: Listener) {
    const backlog = this.pending.length;
    for (let i = 0; i < this.pending.length; i++) {
      const data = this.pending[i];
      if (first && i < backlog) deliver(first, data);
      else for (const listener of this.listeners) deliver(listener, data);
    }
    this.pending.length = 0;
  }

  close() {
    this.state = "closed";
    this.pending.length = 0;
    this.listeners.clear();
  }
}
