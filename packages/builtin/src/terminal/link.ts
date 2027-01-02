import { useSyncExternalStore } from "react";
import { inactiveStatus, type ChannelEnd, type TerminalStatus } from "@asterism-app/sdk/contracts";
import type { RendererChannel, RendererResourceContext } from "@asterism-app/sdk/renderer";
import { TerminalStatusChannel } from "./contract.ts";

type Observation = { status: TerminalStatus; end: ChannelEnd | null };
const initial: Observation = { status: inactiveStatus, end: null };

/** The title and body share a status subscription. Only mounted consumers keep the channel open. */
class TerminalStatusStore {
  private current = initial;
  private readonly listeners = new Set<() => void>();
  private channel: RendererChannel<never, TerminalStatus> | null = null;

  constructor(private readonly open: RendererResourceContext["openChannel"]) {}

  private publish(value: Observation) {
    this.current = value;
    for (const listener of this.listeners) listener();
  }

  snapshot = () => this.current;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    if (!this.channel) {
      const channel = this.channel = this.open(TerminalStatusChannel);
      channel.onMessage(status => this.publish({ status, end: null }));
      void channel.closed.then(end => {
        if (this.channel === channel) this.publish({ status: this.current.status, end });
      });
    }
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size) return;
      this.channel?.close();
      this.channel = null;
      this.current = initial;
    };
  };
}

export function useTerminalStatus(object: RendererResourceContext) {
  const store = object.retained.get("asterism.builtin/terminal.status", () => new TerminalStatusStore(object.openChannel));
  return useSyncExternalStore(store.subscribe, store.snapshot);
}
