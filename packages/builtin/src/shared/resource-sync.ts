import type { ResourceRef } from "@asterism-app/sdk/contracts";

const listeners = new Map<string, Set<() => void>>();

const keyOf = (ref: Pick<ResourceRef, "sessionId" | "id">) => `${ref.sessionId}:${ref.id}`;

/** Notify mounted detail islands that a resource's projected view changed. */
export function notifyResourceChange(ref: Pick<ResourceRef, "sessionId" | "id">): void {
  const entries = listeners.get(keyOf(ref));
  if (!entries) return;
  for (const listener of entries) listener();
}

/** Subscribe a resource detail island to card-level view updates for the same resource. */
export function subscribeResourceChange(ref: Pick<ResourceRef, "sessionId" | "id">, listener: () => void): () => void {
  const key = keyOf(ref);
  let entries = listeners.get(key);
  if (!entries) {
    entries = new Set();
    listeners.set(key, entries);
  }
  entries.add(listener);
  return () => {
    entries.delete(listener);
    if (entries.size === 0) listeners.delete(key);
  };
}
