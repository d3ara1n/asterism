import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { SessionPreviewObject } from "@asterism-app/runtime/shared/session";
import type { ApplicationController } from "../../app/controller";
import { host } from "../../host";
import { runtime } from "../../runtime";
import { initialSelection, islandItems, islandKey, reconcileSelection, resolveIslandItems, viewItem, type IslandCatalog, type IslandItem } from "./membership";

/** Read saved identities without opening sleeping sessions. A live workbench already carries the authoritative list. */
function useIslandCatalog(members: readonly IslandItem[]) {
  const [catalog, setCatalog] = useState<IslandCatalog>(new Map());
  const sessions = useRef(new Set<string>());

  function apply(sessionId: string, objects: readonly (SessionPreviewObject & { retiring?: boolean })[]) {
    if (!sessions.current.has(sessionId)) return;
    const entries = objects.filter(item => !item.retiring).map(({ id, kind, title }) => ({ id, kind, title }));
    setCatalog(previous => new Map(previous).set(sessionId, entries));
  }

  async function read(sessionId: string) {
    const result = await runtime.session.execute({ type: "resources.read", sessionId });
    if (result.ok && result.reply.kind === "resources") apply(sessionId, result.reply.objects);
    else if (!result.ok && result.error.code === "not_found") apply(sessionId, []);
    else if (!result.ok) console.error("Island resource lookup failed.", result.error);
  }

  useEffect(() => {
    const stop = runtime.session.onChanged(event => {
      const { sessionId } = event;
      if (!sessions.current.has(sessionId)) return;
      if (event.kind === "session.resources" || event.kind === "session.lifecycle") void read(sessionId);
      if (event.kind === "session.catalog" && event.objects) apply(sessionId, event.objects);
      if (event.kind === "session.snapshot") apply(sessionId, event.data.workbench.objects);
      if (event.kind === "session.changed" && event.workbench) apply(sessionId, event.workbench.objects);
    });
    return () => { sessions.current.clear(); stop(); };
  }, []);

  useEffect(() => {
    const next = new Set(members.map(item => item.resource.sessionId));
    const previous = sessions.current;
    sessions.current = next;
    if ([...previous].some(id => !next.has(id)))
      setCatalog(current => new Map([...current].filter(([id]) => next.has(id))));
    for (const id of next) if (!previous.has(id)) void read(id);
  }, [members]);
  return catalog;
}

export function useIslandSelection(controller: ApplicationController) {
  const { island, resourceActivities, snapshot } = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const [stowed, setStowed] = useState(false);
  const [selection, select] = useState(initialSelection);
  const members = islandItems(island, resourceActivities, snapshot?.sessions ?? [], selection.viewing);
  const catalog = useIslandCatalog(members);
  const { state, item, index, items } = reconcileSelection(selection, resolveIslandItems(members, catalog));
  if (state !== selection) select(state);
  const viewed = state.viewing?.resource;
  useEffect(() => { host.dynamicIsland?.view(viewed ?? null); }, [viewed]);
  const target = item?.available ? item.resource : null;
  const openMain = useCallback(() => { if (target) host.dynamicIsland?.open(target); }, [target]);

  const count = items.length;
  return {
    stowed, setStowed,
    item, index, count, expanded: !!viewed, direction: state.direction, occurrence: state.occurrence,
    ambiguous: item && items.some(entry => entry.resource.sessionId !== item.resource.sessionId && entry.title === item.title),
    unread: items.filter((entry, position) => position !== index && entry.notice !== null).length,
    move(delta: number) {
      if (count < 2) return;
      const next = items[(index + delta + count) % count]!;
      select({ ...state, direction: delta, selected: islandKey(next.resource), viewing: viewed ? viewItem(next) : null });
    },
    toggle() { select({ ...state, viewing: viewed || !item ? null : viewItem(item) }); },
    async pin() {
      if (item) await host.dynamicIsland?.pin({ resource: item.resource, title: item.title }, !item.pinned);
    },
    openMain,
  };
}
