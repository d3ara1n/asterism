import { clientUuid } from "../../../shared/client-uuid.ts";
import { useRendererCalls } from "@asterism-app/sdk/renderer";
import { useEffect, useRef } from "react";

import type { WorkbenchSnapshot } from "../../../shared/workbench";
import { useModuleViews } from "../../modules/views";
import { restoreIslands } from "../../shared/weave/model";
import { useIsland, useIslandStrip, type IslandSpec, type StripIsland, type StripState } from "../../shared/weave/Screen";
import { resolveResourceIsland } from "../plugins/scope";
import type { WorkbenchOperation } from "../session/controller";
import type { WorkbenchStore } from "./context";
import { objectIslandSpec } from "./ObjectIsland";

/** Temporary islands cannot be recorded as owners or focus of the restorable arrangement. */
function persistedArrangement(state: Pick<StripState, "islands" | "focus" | "rootVisible">, root: string): Pick<WorkbenchSnapshot, "islands" | "focusedIslandId" | "canvasVisible"> {
  const persisted = state.islands.filter(island => island.spec.restore);
  const ids = new Set(persisted.map(island => island.id));
  return {
    islands: persisted.map(island => ({
      id: island.id, size: island.size, view: island.spec.restore!,
      owner: island.owner !== null && (island.owner === root || ids.has(island.owner)) ? island.owner : null,
    })),
    focusedIslandId: state.focus !== null && ids.has(state.focus) ? state.focus : null,
    canvasVisible: persisted.length === 0 ? true : state.rootVisible,
  };
}

/**
 * Session island lifecycle within the workbench: restore the stored arrangement on mount, record it while the strip belongs to this session,
 * and close islands whose content left the current projection. Unrestorable entries are dropped without affecting the others.
 */
export function useSessionIslands({ session, run, store, onHome }: {
  session: WorkbenchSnapshot; run: (command: WorkbenchOperation) => Promise<boolean>; store: WorkbenchStore; onHome: () => void;
}) {
  const strip = useIslandStrip();
  const root = useIsland().id;
  const registry = useModuleViews();
  const calls = useRendererCalls();
  const latest = useRef({ session, run, onHome });
  latest.current = { session, run, onHome };

  useEffect(() => {
    let cancelled = false;
    const { id: sessionId, islands: entries, focusedIslandId, canvasVisible } = latest.current.session;
    let saved = JSON.stringify({ islands: entries, focusedIslandId, canvasVisible });
    const unsubscribe = strip.subscribe(() => {
      const state = strip.getSnapshot();
      if (state.scope !== sessionId) return;
      const arrangement = persistedArrangement(state, root);
      const serialized = JSON.stringify(arrangement);
      if (serialized === saved) return;
      saved = serialized;
      void latest.current.run({ type: "islands.set", sessionId, ...arrangement });
    });

    void (async () => {
      const restored: StripIsland[] = [];
      const renamed = new Map<string, string>();
      for (const entry of entries) {
        const { session } = latest.current;
        let spec: IslandSpec | null = null;
        if (entry.view.kind === "object") {
          const objectId = entry.view.objectId;
          const object = session.objects.find(item => item.id === objectId && !item.retiring);
          spec = object ? objectIslandSpec({ store, sessionId, object, icon: registry.resource(object.kind).icon, origin: null, onHome: () => latest.current.onHome() }) : null;
        } else {
          const resourceId = entry.view.resourceId;
          spec = await resolveResourceIsland(registry, calls, session.objects.find(item => item.id === resourceId && !item.retiring), sessionId, entry.view);
          if (cancelled) return;
        }
        if (!spec) continue;
        const { key, ...content } = spec;
        const id = clientUuid();
        renamed.set(entry.id, id);
        restored.push({ id, key, owner: entry.owner, size: entry.size, spec: { ...content, origin: null } });
      }
      if (cancelled) return;
      // Islands opened while restoring stay after the restored arrangement and keep their live focus.
      const current = strip.getSnapshot();
      const rebuilt = restored.map(island => ({ ...island,
        owner: island.owner === null ? null : renamed.get(island.owner) ?? island.owner,
      }));
      const arrangement = restoreIslands(rebuilt, {
        keep: new Set([root]), current: current.islands,
        focus: current.islands.some(island => island.id === current.focus)
          ? current.focus : focusedIslandId === null ? null : renamed.get(focusedIslandId) ?? null,
      });
      const rootVisible = arrangement.islands.length === 0 ? true : (current.islands.length > 0 ? current.rootVisible : canvasVisible);
      // Fresh instance IDs alone do not change the saved arrangement.
      if (!current.islands.length) saved = JSON.stringify(persistedArrangement({ ...arrangement, rootVisible }, root));
      strip.set({ ...arrangement, rootVisible, scope: sessionId });
    })();
    return () => { cancelled = true; unsubscribe(); };
  }, [strip, root, registry, calls, store]);

  // Removed or retiring content invalidates its island and the islands it opened; their guards no longer protect live content.
  useEffect(() => {
    const live = new Set(session.objects.filter(object => !object.retiring).map(object => object.id));
    for (const island of strip.getSnapshot().islands) {
      const view = island.spec.restore;
      if (view && !live.has(view.kind === "object" ? view.objectId : view.resourceId)) void strip.close(island.id, { force: true });
    }
  }, [session.objects, strip]);
}
