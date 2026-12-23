import { useEffect, useState, useSyncExternalStore } from "react";
import type { DynamicIslandState } from "@asterism-app/runtime/shared/dynamic-island";
import type { ApplicationController } from "../../app/controller";
import { host } from "../../host";
import { islandItems, islandKey, selectedIndex, type IslandItem } from "./membership";

const empty: DynamicIslandState["notices"] = [];

export function useIslandSelection(controller: ApplicationController) {
  const { island, resourceActivities, snapshot } = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const [viewing, setViewing] = useState<IslandItem | null>(null);
  const [selection, select] = useState<{ id: string | null; previous: typeof empty }>({ id: null, previous: empty });
  const items = islandItems(island, resourceActivities, snapshot?.sessions ?? [], viewing);
  const count = items.length;
  const notices = island?.notices ?? empty;
  const index = selectedIndex(items, selection.id, !!viewing, notices, selection.previous);
  const item = items[index] ?? null;
  const current = item ? islandKey(item.resource) : null;
  if (current !== selection.id || notices !== selection.previous) select({ id: current, previous: notices });
  // Keep the consumed outcome while it is being read, never through a subsequent run.
  if (viewing?.notice && item?.working) setViewing({ ...viewing, notice: null });
  const viewed = viewing?.resource;
  useEffect(() => {
    host.dynamicIsland?.view(viewed ?? null);
  }, [viewed]);

  return {
    item: item && viewing && !item.working && !item.notice ? { ...item, notice: viewing.notice } : item,
    index, count, expanded: !!viewing,
    unread: items.filter((entry, position) => position !== index && entry.notice !== null).length,
    move(delta: number) {
      if (count < 2) return;
      const next = items[(index + delta + count) % count]!;
      select({ id: islandKey(next.resource), previous: notices });
      if (viewing) setViewing(next);
    },
    toggle() { setViewing(viewing ? null : item); },
    async pin() {
      if (item) await host.dynamicIsland?.pin({ resource: item.resource, title: item.title }, !item.pinned);
    },
    openMain() { if (item) host.dynamicIsland?.open(item.resource); },
  };
}
