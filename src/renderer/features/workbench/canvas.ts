import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import { getNodesBounds, useReactFlow, useViewportStore, useShallow, useNodesStore } from "@xyflow/react";
import type { CardSize, Point } from "@asterism-app/runtime/shared/workbench";
import { useModuleViews } from "../../modules/views";
import { useWorkbench } from "./context";
import type { ObjectNodeType } from "./ObjectNode";
import { placeObject } from "./placement";
import { cardSize, fallbackCardAppearance } from "./sizing";
import { defaultOverviewMinZoom, locateViewport, overviewMinZoom } from "./viewport";
import { operationSucceeded, toast } from "../../shared/toast";
import { useI18n } from "../../shared/i18n";
import { workbenchMessages } from "../../messages/workbench";
import { arrangeObjects } from "./arrange";

export type ObjectPlacement = { sessionId: string; position: Point; selectedObjectIds: string[] };
export type LocateOptions = { select?: boolean; expand?: boolean; detail?: boolean };

/** Public workbench canvas entry; the canvas manages screen dimensions, measurement, animation, and saving. */
export interface WorkbenchCanvas {
  /** Find the nearest free position when none is specified; return null when not ready. Capture the selection when obtaining the position. */
  findPlacement: (options?: { kind?: string; size?: CardSize }) => ObjectPlacement | null;
  /** Frame the new card with the sole selected card, if any, without changing selection. */
  locateCreatedObject: (objectId: string) => Promise<void>;
  /** Reveal and frame the targets together. Detail keeps a single card readable without changing its fold state. */
  locateObjects: (objectIds: readonly string[], options?: LocateOptions) => Promise<void>;
  /** Explicitly arrange currently visible cards, save all positions, then frame them together. */
  arrange: () => Promise<void>;
}

type LocateRequest = LocateOptions & { objectIds: string[]; token: number };

/** Downstream code consumes only WorkbenchCanvas; React Flow viewport operations and waits are centralized here. */
export function useWorkbenchCanvas(setNodes: Dispatch<SetStateAction<ObjectNodeType[]>>, element: RefObject<HTMLDivElement | null>, active: boolean) {
  const { session, controller, run, ready } = useWorkbench();
  const registry = useModuleViews();
  const i18n = useI18n();
  const flow = useReactFlow<ObjectNodeType>();
  const { width, height } = useViewportStore(useShallow(({ width, height }) => ({ width, height })));
  const available = useRef(ready && active);
  available.current = ready && active;
  const [locating, setLocating] = useState<LocateRequest | null>(null);
  const sequence = useRef(0);
  const mounted = useRef(true);
  const arrangement = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => { arrangement.current?.abort(); }, [ready, active]);
  useLayoutEffect(() => {
    if (!ready || !active) { sequence.current++; setLocating(null); }
  }, [ready, active]);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; sequence.current++; };
  }, []);

  const findPlacement = useCallback<WorkbenchCanvas["findPlacement"]>((options = {}) => {
    const state = controller.getSnapshot();
    const host = element.current;
    if (!mounted.current || !available.current || state.navigating || state.status !== "ready"
      || !host?.clientWidth || !host.clientHeight || !flow.viewportInitialized) return null;
    const viewport = flow.getViewport();
    const center = { x: (host.clientWidth / 2 - viewport.x) / viewport.zoom, y: (host.clientHeight / 2 - viewport.y) / viewport.zoom };
    const appearance = options.kind ? registry.resource(options.kind).card ?? fallbackCardAppearance : fallbackCardAppearance;
    const current = flow.getNodes();
    // Reserve expanded dimensions for new items; measured collapsed height must not become the space limit for future expansion.
    const views = new Map(state.data?.workbench.views.map(view => [view.objectId, view]));
    const occupied = current.map(node => {
      const appearance = registry.card(node.data.object.presentation) ?? fallbackCardAppearance;
      const size = cardSize(appearance, views.get(node.id)?.size);
      return { id: node.id, position: node.position, width: node.width ?? size.width,
        height: node.data.collapsed ? size.height : node.height ?? size.height };
    });
    return {
      sessionId: controller.sessionId,
      position: placeObject(center, cardSize(appearance, options.size), occupied),
      selectedObjectIds: current.filter(node => node.selected).map(node => node.id),
    };
  }, [controller, element, flow, registry]);

  const locateObjects = useCallback<WorkbenchCanvas["locateObjects"]>(async (ids, options) => {
    const state = controller.getSnapshot();
    const workbench = state.data?.workbench;
    const objectIds = [...new Set(ids)];
    if (!mounted.current || !available.current || state.navigating || state.status !== "ready" || !workbench || !objectIds.length) return;
    const objects = new Set(workbench.objects.map(object => object.id));
    if (!objectIds.every(id => objects.has(id))) return;
    const token = ++sequence.current;
    setLocating(null);
    const valid = () => {
      const current = controller.getSnapshot();
      return mounted.current && sequence.current === token && current.status === "ready"
        && !current.navigating;
    };
    const hidden = new Set(workbench.views.filter(view => view.hidden).map(view => view.objectId));
    const collapsed = options?.expand
      ? new Set(workbench.views.filter(view => view.collapsed).map(view => view.objectId))
      : new Set<string>();
    for (const objectId of objectIds) {
      const revealHidden = hidden.has(objectId);
      const revealCollapsed = collapsed.has(objectId);
      if (!revealHidden && !revealCollapsed) continue;
      if (!valid() || !operationSucceeded(await controller.execute({
        type: "view.set", sessionId: controller.sessionId, objectId,
        ...(revealHidden ? { hidden: false } : {}),
        ...(revealCollapsed ? { collapsed: false } : {}),
      }))) return;
    }
    // Acceptance is separate from node projection; the canvas waits for all targets to be measured instead of guessing that a particular frame has finished rendering.
    if (valid()) setLocating({ ...options, objectIds, token });
  }, [controller]);

  const locateCreatedObject = useCallback<WorkbenchCanvas["locateCreatedObject"]>(objectId => {
    const selected = flow.getNodes().filter(node => node.selected && node.id !== objectId);
    return locateObjects(selected.length === 1 ? [selected[0].id, objectId] : [objectId]);
  }, [flow, locateObjects]);

  const arrange = useCallback(async () => {
    const state = controller.getSnapshot();
    const current = flow.getNodes();
    if (arrangement.current || !mounted.current || !available.current || state.navigating
      || state.status !== "ready" || !state.data || !current.length) return;
    const scope = new AbortController();
    arrangement.current = scope;
    try {
      const views = new Map(state.data.workbench.views.map(view => [view.objectId, view]));
      const positions = await arrangeObjects(current.map(node => {
        const size = cardSize(registry.card(node.data.object.presentation) ?? fallbackCardAppearance, views.get(node.id)?.size);
        return {
          id: node.id, position: node.position, width: node.width ?? node.measured?.width ?? size.width,
          height: node.data.collapsed ? node.measured?.height ?? size.height : node.height ?? node.measured?.height ?? size.height,
        };
      }), state.data.workbench.links, scope.signal);
      scope.signal.throwIfAborted();
      if (!await run({ type: "views.position", sessionId: controller.sessionId, positions }) || scope.signal.aborted) return;
      // Framing after arrangement includes only participating objects still visible, honoring hiding or removal performed by the user during calculation.
      const latest = controller.getSnapshot().data?.workbench;
      const hidden = new Set(latest?.views.filter(view => view.hidden).map(view => view.objectId));
      const visible = new Set(latest?.objects.filter(object => !hidden.has(object.id)).map(object => object.id));
      await locateObjects(positions.filter(item => visible.has(item.objectId)).map(item => item.objectId));
    } catch (error) {
      if (!scope.signal.aborted) {
        console.error("Workbench layout failed.", error);
        toast.error(i18n.formatMessage(workbenchMessages.arrangeFailed));
      }
    } finally {
      arrangement.current = null;
    }
  }, [controller, flow, run, locateObjects, i18n, registry]);

  const targetsReady = useNodesStore(({ nodeLookup }) => !!locating && locating.objectIds.every(id => {
    const node = nodeLookup.get(id);
    if (!node?.measured.width || !node.measured.height) return false;
    // A collapsed header is already measured. Wait for the expanded shell when revealing its content.
    return !locating.expand || (node.height !== undefined && node.measured.height === Math.round(node.height));
  }));
  useEffect(() => {
    if (!locating || !targetsReady || !width || !height || !flow.viewportInitialized) return;
    let active = true, animating = false;
    const frame = requestAnimationFrame(() => {
      if (sequence.current !== locating.token || !element.current) return;
      if (locating.select) {
        const ids = new Set(locating.objectIds);
        setNodes(current => current.map(node => ids.has(node.id) === !!node.selected ? node : { ...node, selected: ids.has(node.id) }));
      }
      const bounds = flow.getNodesBounds(locating.objectIds);
      const detail = locating.objectIds.length === 1 && (locating.detail || locating.expand);
      const viewport = locateViewport(bounds, width, height, detail ? "detail" : "fit");
      animating = true;
      void flow.setViewport(viewport, { duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 420 }).then(() => {
        animating = false;
        if (!active || sequence.current !== locating.token || controller.getSnapshot().navigating) return;
        setLocating(current => current?.token === locating.token ? null : current);
        void run({ type: "viewport.set", sessionId: controller.sessionId, viewport: flow.getViewport() });
      });
    });
    return () => {
      active = false; cancelAnimationFrame(frame);
      if (animating) void flow.setViewport(flow.getViewport(), { duration: 0 });
    };
  }, [locating, targetsReady, width, height, flow, element, setNodes, controller, run]);

  const minZoom = useNodesStore(({ nodes, nodeLookup }) => width && height
    ? overviewMinZoom(getNodesBounds(nodes, { nodeLookup }), width, height)
    : Math.min(defaultOverviewMinZoom, session.viewport.zoom));
  const api = useMemo<WorkbenchCanvas>(() => ({ findPlacement, locateCreatedObject, locateObjects, arrange }),
    [findPlacement, locateCreatedObject, locateObjects, arrange]);
  return { api, minZoom };
}
