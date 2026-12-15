export interface SessionEntryIdentity { id: string }
export type SessionEntrySelection = string;
/** An explicit unavailable selection stays unresolved, even when another sole entry remains. */
export function resolveSessionEntry<T extends SessionEntryIdentity>(entries: readonly T[], selection: SessionEntrySelection | null): T | null {
  if (selection) return entries.find(entry => entry.id === selection) ?? null;
  return entries.length === 1 ? entries[0]! : null;
}
export const sessionEntryKey = (entry: SessionEntryIdentity) => entry.id;
