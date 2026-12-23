import type { ResourceActivity, ResourceNotice, ResourceRef } from "@asterism-app/sdk/contracts";
import type { DynamicIslandState, IslandPin } from "@asterism-app/runtime/shared/dynamic-island";
import { summarizeResourceNotices } from "../../app/resource-status";

export interface IslandItem extends IslandPin {
  sessionTitle: string;
  available: boolean;
  sleeping: boolean;
  pinned: boolean;
  working: boolean;
  notice: ResourceNotice["kind"] | null;
}
export function islandKey(resource: ResourceRef) {
  return JSON.stringify([resource.sessionId, resource.id]);
}

/** Reading consumes a mark, not the expanded item. Never carry a pin or work flag across projections. */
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
        sleeping: session?.sleeping ?? false, pinned: false, working: false, notice: null };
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
  for (const mark of state.notices) {
    const item = ensure(mark);
    item.title = mark.title;
    item.notice = item.notice ? summarizeResourceNotices([mark, { kind: item.notice }])! : mark.kind;
  }
  if (viewing) ensure(viewing);
  return [...items.values()];
}

/** Only new reminders may take the compact selection. Changes to work or pins never rotate it. */
export function selectedIndex(items: readonly IslandItem[], selected: string | null, expanded: boolean,
  notices: DynamicIslandState["notices"], previous: DynamicIslandState["notices"]) {
  const added = !expanded && notices !== previous && notices.findLast(mark => !previous.some(old =>
    old.kind === mark.kind && islandKey(old.resource) === islandKey(mark.resource)));
  const target = added ? islandKey(added.resource) : selected;
  return Math.max(0, items.findIndex(item => islandKey(item.resource) === target));
}
