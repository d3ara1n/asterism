import type { ChannelValue } from "@asterism-app/sdk/contracts";

type Listener = (data: ChannelValue) => void;

function deliver(listener: Listener, data: ChannelValue) {
  try { listener(data); } catch (error) { console.error("Channel listener failed.", error); }
}

/** Both channel ends buffer only until the first subscription, not across later gaps in listeners. */
export class ChannelInbox {
  private listeners = new Map<Listener, () => void>();
  private readonly pending: ChannelValue[] = [];
  private state: "waiting" | "open" | "closed" = "waiting";

  onMessage(listener: Listener) {
    if (this.state === "closed") return () => {};
    const existing = this.listeners.get(listener);
    if (existing) return existing;
    const unsubscribe = () => {
      if (this.listeners.get(listener) === unsubscribe) this.listeners.delete(listener);
    };
    // New subscriptions join the next frame. The unsubscribe handle identifies this registration.
    this.listeners = new Map(this.listeners).set(listener, unsubscribe);
    if (this.state === "waiting") {
      this.state = "open";
      this.drain(listener);
    }
    return unsubscribe;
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
      else for (const [listener, unsubscribe] of this.listeners) {
        if (this.listeners.get(listener) === unsubscribe) deliver(listener, data);
      }
    }
    this.pending.length = 0;
  }

  close() {
    this.state = "closed";
    this.pending.length = 0;
    this.listeners.clear();
  }
}
