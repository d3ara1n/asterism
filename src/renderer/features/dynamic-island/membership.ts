import type { ResourceActivity, ResourceNotice, ResourceRef } from "@asterism-app/sdk/contracts";
import type { DynamicIslandState, IslandPin } from "@asterism-app/runtime/shared/dynamic-island";
import type { SessionPreviewObject } from "@asterism-app/runtime/shared/session";

export interface IslandItem extends IslandPin {
  sessionTitle: string;
  available: boolean;
  sleeping: boolean;
  pinned: boolean;
  working: boolean;
  notice: ResourceNotice["kind"] | null;
  occurrence: number;
}
export function islandKey(resource: ResourceRef) {
  return JSON.stringify([resource.sessionId, resource.id]);
}

export type IslandCatalog = ReadonlyMap<string, readonly SessionPreviewObject[]>;

/** The reasons to appear are independent. */
export function islandItems(state: DynamicIslandState | null, activities: readonly ResourceActivity[],
  sessions: readonly { id: string; title: string; sleeping: boolean }[], viewing: IslandPin | null) {
  const items = new Map<string, IslandItem>();
  if (!state?.enabled) return [];
  const byId = new Map(sessions.map(session => [session.id, session]));
  function ensure({ resource, title }: IslandPin) {
    const key = islandKey(resource);
    let item = items.get(key);
    if (!item) {
      const session = byId.get(resource.sessionId);
      item = { resource, title, sessionTitle: session?.title ?? "", available: !!session,
        sleeping: session?.sleeping ?? false, pinned: false, working: false, notice: null, occurrence: 0 };
      items.set(key, item);
    }
    return item;
  }
  for (const pin of state.pins) ensure(pin).pinned = true;
  for (const activity of activities) {
    if (activity.kind !== "work") continue;
    const item = ensure(activity);
    item.working = true;
    item.title = activity.title;
  }
  // The desktop keeps every unread kind for the workbench. The island presents the most recent event.
  for (const mark of state.notices) {
    const item = ensure(mark);
    if (mark.occurrence <= item.occurrence) continue;
    item.title = mark.title;
    item.notice = mark.kind;
    item.occurrence = mark.occurrence;
  }
  if (viewing) ensure(viewing);
  return [...items.values()];
}

/** A saved identity supersedes the title captured at the start of work, pin or notification time. */
export function resolveIslandItems(items: IslandItem[], catalog: IslandCatalog) {
  return items.map(item => {
    const objects = catalog.get(item.resource.sessionId);
    if (!objects) return item;
    const object = objects.find(entry => entry.id === item.resource.id && entry.kind === item.resource.kind);
    return object ? { ...item, title: object.title } : { ...item, available: false };
  });
}

export interface Selection {
  order: string[];
  selected: string | null;
  viewing: (IslandPin & { notice: IslandItem["notice"] }) | null;
  occurrence: number;
  direction: number;
}
export const initialSelection: Selection = { order: [], selected: null, viewing: null, occurrence: 0, direction: 1 };

/** Keep surviving neighbors in place even when the reason for membership changes. New members join at the end. */
export function reconcileSelection(previous: Selection, members: IslandItem[]) {
  const remaining = new Map(members.map(item => [islandKey(item.resource), item]));
  const items: IslandItem[] = [];
  for (const key of previous.order) {
    const item = remaining.get(key);
    if (item) { items.push(item); remaining.delete(key); }
  }
  items.push(...remaining.values());
  const order = items.map(item => islandKey(item.resource));
  const fresh = items.filter(item => item.occurrence > previous.occurrence).sort((a, b) => b.occurrence - a.occurrence);
  const current = items.find(item => islandKey(item.resource) === previous.selected);
  const attention = fresh.find(item => item.notice === "attention");
  const incoming = attention ?? (current?.notice === "attention" && current.working ? null : fresh[0]);
  const target = previous.viewing ? current : incoming ?? current;
  const item = target ?? items[0] ?? null;
  const selected = item && islandKey(item.resource);
  const index = item ? items.indexOf(item) : 0;
  const occurrence = fresh[0]?.occurrence ?? previous.occurrence;
  let viewing = previous.viewing;
  if (!item) viewing = null;
  else if (viewing && item.working && viewing.notice) viewing = { ...viewing, notice: null };
  const changed = selected !== previous.selected || occurrence !== previous.occurrence || viewing !== previous.viewing
    || order.length !== previous.order.length || order.some((id, i) => previous.order[i] !== id);
  const direction = incoming && !viewing && selected !== previous.selected
    ? (index < order.indexOf(previous.selected ?? "") ? -1 : 1) : previous.direction;
  const state = changed ? { order, selected, occurrence, viewing, direction } : previous;
  return { state, items, index, item: item && viewing && !item.working && !item.notice ? { ...item, notice: viewing.notice } : item };
}

export function viewItem({ resource, title, notice }: IslandItem) {
  return { resource, title, notice };
}
