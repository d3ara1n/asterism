import { useEffect, useRef, useState } from "react";
import type { ResourceRef } from "@asterism-app/sdk/contracts";
import type { RendererResourceOpener } from "@asterism-app/sdk/renderer";

interface PendingJump {
  readonly id: string;
  readonly token: number;
}

let sequence = 0;
const pending = new Map<string, PendingJump>();
const listeners = new Map<string, Set<() => void>>();

const keyOf = (ref: Pick<ResourceRef, "sessionId" | "id">) => `${ref.sessionId}:${ref.id}`;

/** Queue an in-card jump target for a resource and notify any currently mounted card. */
export function requestResourceJump(ref: Pick<ResourceRef, "sessionId" | "id">, id: string): number {
  const key = keyOf(ref);
  const token = ++sequence;
  pending.set(key, { id, token });
  const entries = listeners.get(key);
  if (entries) for (const listener of entries) listener();
  return token;
}

/** Cancel a previously queued jump if it has not been replaced or consumed. */
export function clearResourceJump(ref: Pick<ResourceRef, "sessionId" | "id">, token: number): void {
  const key = keyOf(ref);
  if (pending.get(key)?.token === token) pending.delete(key);
}

/**
 * Open a resource reference targeting an item inside its card or object island.
 * Locates/reveals the target view BEFORE queueing the jump so background island opens (focus: false) do not get consumed by an unmounting canvas card.
 */
export function createJumpOpener(parseLocation: (location: string) => string | null): RendererResourceOpener {
  return async (location, { resource, locate, focus }) => {
    const id = parseLocation(location);
    if (!id) return false;
    const ok = await locate({ focus });
    if (ok) requestResourceJump(resource, id);
    return ok;
  };
}

/** Consume queued in-card jumps once the card's data is ready to resolve the target. */
export function usePendingResourceJump(
  ref: Pick<ResourceRef, "sessionId" | "id">,
  ready: boolean,
  onJump: (id: string) => void,
): void {
  const [signal, setSignal] = useState(0);
  const handler = useRef(onJump);
  handler.current = onJump;

  useEffect(() => {
    const key = keyOf(ref);
    let entries = listeners.get(key);
    if (!entries) {
      entries = new Set();
      listeners.set(key, entries);
    }
    const notify = () => { setSignal(value => value + 1); };
    entries.add(notify);
    return () => {
      entries.delete(notify);
      if (entries.size === 0) listeners.delete(key);
    };
  }, [ref.sessionId, ref.id]);

  useEffect(() => {
    if (!ready) return;
    const key = keyOf(ref);
    const entry = pending.get(key);
    if (!entry) return;
    pending.delete(key);
    handler.current(entry.id);
  }, [ref.sessionId, ref.id, ready, signal]);
}
