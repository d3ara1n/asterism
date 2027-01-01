import { RendererNavigationProvider, type DropItem } from "@asterism-app/sdk/renderer";
import {
  ReactFlowProvider, ReactFlow, useReactFlow, useReactFlowStoreApi, useConnection, useNodesStore, useShallow,
  ConnectionMode, ConnectionLineType, type NodeChangeset, type EdgeChangeset, type Connection, type IsValidConnection,
} from "@xyflow/react";
import { Crosshair, Maximize, Minus, Plus, RotateCcw } from "lucide-react";
import { cubicBezier } from "motion";
import { memo, useCallback, useEffect, useLayoutEffect, useImperativeHandle, useMemo, useRef, useState, useSyncExternalStore, type Ref } from "react";

import { clientUuid } from "@asterism-app/runtime/shared/client-uuid.ts";
import { maximumViewportZoom, objectIslandId, type Point, type WorkbenchSnapshot } from "@asterism-app/runtime/shared/workbench";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { objectsMessages } from "../../messages/objects";
import { workbenchMessages } from "../../messages/workbench";
import { WorkbenchObjectProvider } from "../../modules/object-context";
import { useModuleViews } from "../../modules/views";
import { useI18n } from "../../shared/i18n";
import { openIsland } from "../../shared/weave/model";
import { useIsland, useIslandStrip } from "../../shared/weave/Weave";
import { easeOut, fastDuration } from "../../shared/weave/motion";
import { useAppearance, useScheme } from "../appearance/state";
import { dropCandidates, type DragKind, type DropStatus } from "../creation/routing";
import { dragKinds, snapshotDrop } from "../creation/snapshot";
import type { WorkbenchOperation } from "../session/controller";
import { useWorkbenchCanvas, type LocateOptions, type WorkbenchCanvas } from "./canvas";
import { connectionEdges, edgeSelection, type WorkbenchEdge } from "./connections";
import { handleSizeVariables, LinkConnectionLine, linkEdgeTypes } from "./LinkEdge";
import { CardActionsProvider, WorkbenchContext, useWorkbench, type WorkbenchEnvironment, type WorkbenchIslands, type WorkbenchStore, type WorkbenchView } from "./context";
import { objectIslandSpec } from "./ObjectIsland";
import { useSessionIslands } from "./session-islands";
import { workbenchNodes } from "./nodes";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { ObjectNode, type ObjectNodeType } from "./ObjectNode";
import { WorkbenchBackground, WorkbenchFooter } from "./WorkbenchSurface";
import { cardDetailZoom } from "./viewport";

const nodeTypes = { object: ObjectNode };
const zoomResetEase = cubicBezier(...easeOut);
const connectionLineTypes = { default: ConnectionLineType.Bezier, step: ConnectionLineType.Step, smoothstep: ConnectionLineType.SmoothStep };
/** Titlebar actions reach the canvas through this handle; panels are fixed islands owned by the application. */
export interface WorkbenchHandle {
  canvas: WorkbenchCanvas;
}

type DropHandlers = {
  dropStatus(kinds: readonly DragKind[]): DropStatus;
  onDropItems(items: readonly DropItem[], origin: Point, offeredTypes?: readonly string[]): void;
};

const isEditable = (target: EventTarget | null) => target instanceof Element
  && (target.closest("input, textarea") !== null || (target instanceof HTMLElement && target.isContentEditable));
type Props = WorkbenchEnvironment & DropHandlers & {
  ref?: Ref<WorkbenchHandle>; onHome(): void; overview?: boolean; active: boolean;
  /** Application-owned environment outlet: object and panel islands obtain the same environment outside the workbench subtree through it. */ store: WorkbenchStore;
};
type Run = (command: WorkbenchOperation) => Promise<boolean>;
type PendingLocate =
  | { kind: "created"; objectId: string; resolve: () => void }
  | { kind: "objects"; ids: readonly string[]; options?: LocateOptions; resolve: () => void };

/** Workbench root island: projects peer objects and relationships; agent conversation is only the agent object's card content. */
export function Workbench({ ref, controller, session, ready, run, onHome, store, dropStatus, onDropItems, overview, active }: Props) {
  const i18n = useI18n();
  const registry = useModuleViews();
  const canvasRef = useRef<WorkbenchCanvas>(null);
  const pendingLocate = useRef<PendingLocate | null>(null);
  // Newly opened object islands belong to the canvas; template-restored islands can be ownerless.
  const island = useIsland();
  const strip = useIslandStrip();
  const ensureCanvasFocused = useCallback(() => {
    strip.focus(island.id);
    const current = strip.getSnapshot();
    if (!current.rootVisible) strip.set({ rootVisible: true, focus: island.id, reveal: current.reveal + 1 });
  }, [strip, island]);
  const canvas = useMemo<WorkbenchCanvas>(() => ({
    findPlacement: options => canvasRef.current?.findPlacement(options) ?? null,
    locateCreatedObject: objectId => {
      ensureCanvasFocused();
      if (canvasRef.current) return canvasRef.current.locateCreatedObject(objectId);
      return new Promise<void>(resolve => {
        pendingLocate.current?.resolve();
        pendingLocate.current = { kind: "created", objectId, resolve };
      });
    },
    locateObjects: (ids, options) => {
      ensureCanvasFocused();
      if (canvasRef.current) return canvasRef.current.locateObjects(ids, options);
      return new Promise<void>(resolve => {
        pendingLocate.current?.resolve();
        pendingLocate.current = { kind: "objects", ids, options, resolve };
      });
    },
    arrange: async () => { await canvasRef.current?.arrange(); },
  }), [ensureCanvasFocused]);
  const stripState = useSyncExternalStore(strip.subscribe, strip.getSnapshot);
  const canvasVisible = stripState.scope?.id === session.id
    ? (stripState.rootVisible || stripState.islands.length === 0)
    : (session.canvasVisible || session.islands.length === 0);
  useEffect(() => {
    if (!canvasVisible || !canvasRef.current || !pendingLocate.current) return;
    const request = pendingLocate.current;
    pendingLocate.current = null;
    const runLocate = request.kind === "created"
      ? canvasRef.current.locateCreatedObject(request.objectId)
      : canvasRef.current.locateObjects(request.ids, request.options);
    void runLocate.finally(request.resolve);
  }, [canvasVisible]);
  useEffect(() => () => {
    pendingLocate.current?.resolve();
    pendingLocate.current = null;
  }, []);
  const openObjectIds = useMemo(() => {
    if (stripState.scope?.id !== session.id) return "";
    const ids: string[] = [];
    for (const item of stripState.islands) {
      if (item.spec.restore?.kind === "object") ids.push(item.spec.restore.objectId);
    }
    return ids.join("\0");
  }, [stripState.scope?.id, stripState.islands, session.id]);
  const openObjects = useMemo<ReadonlySet<string>>(() => new Set(openObjectIds ? openObjectIds.split("\0") : []), [openObjectIds]);
  const focusedObjectId = useMemo<string | null>(() => {
    if (stripState.scope?.id !== session.id || !stripState.focus) return null;
    const focused = stripState.islands.find(item => item.id === stripState.focus);
    return focused?.spec.restore?.kind === "object" ? focused.spec.restore.objectId : null;
  }, [stripState.scope?.id, stripState.islands, stripState.focus, session.id]);
  const latest = useRef({ session, onHome });
  latest.current = { session, onHome };
  const navigation = useMemo(() => ({ home: () => latest.current.onHome() }), []);
  const islandActions = useMemo<Pick<WorkbenchIslands, "openObject" | "closeObject" | "setCanvasVisible">>(() => ({
    openObject: (objectId, origin, options) => {
      const { session } = latest.current;
      const object = session.objects.find(item => item.id === objectId);
      if (!object) return;
      const spec = objectIslandSpec({
        store, sessionId: session.id, object, icon: registry.resource(object.kind).icon, origin, onHome: navigation.home,
      });
      if (options?.hideCanvas) {
        const current = strip.getSnapshot();
        const { key, ...content } = spec;
        const next = openIsland(current.islands, { id: clientUuid(), key, owner: island.id, size: null, spec: content });
        strip.set({ islands: next.islands, focus: next.island.id, rootVisible: false, reveal: current.reveal + 1 });
        return;
      }
      void island.open(spec, options?.focus === false ? { focus: false } : undefined);
    },
    closeObject: objectId => { void strip.closeByKey(objectIslandId(objectId)); },
    setCanvasVisible: visible => {
      const current = strip.getSnapshot();
      if (!visible) {
        if (current.islands.length === 0) return;
        const focus = current.focus === null || current.focus === island.id ? current.islands[0]!.id : current.focus;
        strip.set({ rootVisible: false, focus, reveal: current.reveal + 1 });
        return;
      }
      strip.focus(island.id);
    },
  }), [island, strip, store, registry, navigation]);
  const islands = useMemo<WorkbenchIslands>(() => ({ ...islandActions, canvasVisible, openObjects, focusedObjectId }),
    [islandActions, canvasVisible, openObjects, focusedObjectId]);
  const cardActions = useMemo(() => ({
    sessionId: session.id, active, ready, run, canvas, openObject: islandActions.openObject, closeObject: islandActions.closeObject,
  }), [session.id, active, ready, run, canvas, islandActions]);
  // Assemble the environment by field, notifying cards and islands only when fields actually change.
  const context = useMemo<WorkbenchView>(
    () => ({ controller, session, ready, run, canvas, islands }),
    [controller, session, ready, run, canvas, islands]);
  const latestContext = useRef(context);
  latestContext.current = context;
  useImperativeHandle(ref, () => ({ canvas }), [canvas]);
  useSessionIslands({ session, run, store, onHome });
  useLayoutEffect(() => store.set(context), [store, context]);
  // On unmount, withdraw the environment written by this workbench so its controller and projection are no longer referenced after leaving the session; exiting islands already have their own environments captured by WorkbenchScope.
  useLayoutEffect(() => () => store.clear(latestContext.current), [store]);

  return <RendererNavigationProvider value={navigation}><WorkbenchContext.Provider value={context}>
    <div className="relative h-full">
      {canvasVisible && <CardActionsProvider value={cardActions}><WorkbenchObjectProvider>
        <ReactFlowProvider><Canvas ref={canvasRef} session={session} run={run} writable={ready}
          dropStatus={dropStatus} onDropItems={onDropItems} overview={overview} active={active}
          focused={stripState.focus === null || stripState.focus === island.id} /></ReactFlowProvider>
      </WorkbenchObjectProvider></CardActionsProvider>}
      {canvasVisible && session.objects.length === 0 && <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <p className="type-caption">{i18n.formatMessage(workbenchMessages.emptyHint)}</p>
      </div>}
    </div>
  </WorkbenchContext.Provider></RendererNavigationProvider>;
}

function Canvas({ ref, session, run, writable, dropStatus, onDropItems, overview, active, focused }: DropHandlers & {
  ref?: Ref<WorkbenchCanvas>; session: WorkbenchSnapshot; run: Run; writable: boolean; overview?: boolean; active: boolean; focused: boolean;
}) {
  const i18n = useI18n();
  const flow = useReactFlow();
  const registry = useModuleViews();
  const { controller } = useWorkbench();
  const viewportElement = useRef<HTMLDivElement>(null);
  const [dropping, setDropping] = useState(false);
  const connecting = useConnection(connection => connection.inProgress);
  useEffect(() => {
    if (!dropping) return;
    const clear = () => setDropping(false);
    const events = new AbortController();
    // A drop on another surface may be consumed before it bubbles back to the workbench.
    const options = { capture: true, signal: events.signal };
    window.addEventListener("drop", clear, options);
    window.addEventListener("dragend", clear, options);
    window.addEventListener("blur", clear, { signal: events.signal });
    return () => events.abort();
  }, [dropping]);
  const scheme = useScheme();
  const { edgeStyle } = useAppearance();
  const { selectionStore, viewportStore } = useReactFlowStoreApi();
  // Follow React Flow's transform directly so zooming doesn't render every label on every frame.
  useLayoutEffect(() => {
    const element = viewportElement.current!;
    const sync = () => {
      const zoom = Math.min(viewportStore.getState().transform[2], cardDetailZoom);
      element.style.setProperty("--overview-zoom", String(zoom));
    };
    sync();
    return viewportStore.subscribe((next, previous) => {
      if (next.transform[2] !== previous.transform[2]) sync();
    });
  }, [viewportStore]);
  const { id: sessionId, objects: resources, views, links, pendingLinks } = session;
  const [nodes, setNodes] = useState(() => workbenchNodes(session, [], registry));
  useEffect(() => {
    setNodes(previous => workbenchNodes({ objects: resources, views }, previous, registry));
  }, [resources, views, registry]);
  const visibleIds = useShallow((items: ObjectNodeType[]) => items.map(node => node.id))(nodes);
  const syncEdges = useCallback((previous: WorkbenchEdge[]) =>
    connectionEdges(visibleIds, [...links, ...pendingLinks ?? []], edgeStyle, writable, previous),
  [visibleIds, links, pendingLinks, edgeStyle, writable]);
  const [edges, setEdges] = useState(() => syncEdges([]));
  useEffect(() => { setEdges(syncEdges); }, [syncEdges]);
  const { api: canvas, minZoom } = useWorkbenchCanvas(setNodes, viewportElement, active);
  // On template entry, frame the initially visible objects; calculate the viewport for the current window and save through the shared positioning entry.
  const [initialObjects, setInitialObjects] = useState(() => overview ? visibleIds : []);
  useEffect(() => {
    if (writable && active && initialObjects.length) {
      void canvas.locateObjects(initialObjects);
      setInitialObjects([]);
    }
  }, [canvas, writable, active, initialObjects]);
  useImperativeHandle(ref, () => canvas, [canvas]);
  const onEdgesChange = useCallback((changes: EdgeChangeset<WorkbenchEdge>) => {
    const selection = edgeSelection(changes, !!selectionStore.getState().userSelectionRect);
    if (!selection.isEmpty()) setEdges(current => selection.applyTo(current));
  }, [selectionStore]);
  const objects = useMemo(() => new Map(resources.map(o => [o.id, o])), [resources]);
  // The backend projects link reception; the source can be any other object.
  const isValidConnection: IsValidConnection = useCallback(({ source, target }) =>
    !!source && !!target && source !== target
    && objects.has(source) && !objects.get(source)?.retiring
    && objects.get(target)?.receivesLinks === true
    && !links.some(link => link.receiverId === target && link.resourceId === source),
  [objects, links]);
  const onConnect = useCallback((c: Connection) => {
    void run({ type: "link.set", sessionId, receiverId: c.target, resourceId: c.source, linked: true });
  }, [run, sessionId]);
  const onEdgesDelete = useCallback((removed: WorkbenchEdge[]) => {
    // A merged connection carries the directed relationships it represents; deleting it entirely unlinks each one, while the backend still records separate events.
    for (const edge of removed) for (const link of edge.data?.links ?? []) {
      if (link.holds !== undefined) continue;
      void run({ type: "link.set", sessionId, receiverId: link.receiverId, resourceId: link.resourceId, linked: false });
    }
  }, [run, sessionId]);
  const canvasDropStatus = (event: React.DragEvent) =>
    !writable || event.defaultPrevented || isEditable(event.target) || !event.dataTransfer.types.length
      ? "disabled" : dropStatus(dragKinds(event.dataTransfer));
  const onDragOver = (event: React.DragEvent) => {
    const status = canvasDropStatus(event);
    // Even unsupported kinds need a drop event; only potential matches get the add overlay.
    if (status !== "disabled") event.preventDefault();
    setDropping(status === "supported");
  };
  const onDrop = (event: React.DragEvent) => {
    setDropping(false);
    if (canvasDropStatus(event) === "disabled") return;
    event.preventDefault();
    const items = snapshotDrop(event.dataTransfer);
    onDropItems(items, flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }), [...event.dataTransfer.types]);
  };
  const saveLayout = useCallback(async (command: WorkbenchOperation) => {
    if (await run(command)) return;
    const snapshot = controller.getSnapshot().data?.workbench;
    if (snapshot) setNodes(current => workbenchNodes(snapshot, current, registry));
  }, [controller, registry, run]);
  const onNodesChange = useCallback((changes: NodeChangeset<ObjectNodeType>) => {
    setNodes(current => changes.applyTo(current));
    for (const change of changes.getByType("dimensions")) {
      if (change.resizing === false && change.dimensions) {
        void saveLayout({ type: "view.set", sessionId, objectId: change.id, size: change.dimensions });
      }
    }
    const positions = changes.getByType("position").flatMap(({ id, position, dragging }) =>
      position && dragging === false ? [{ objectId: id, position }] : []);
    if (positions.length) void saveLayout({ type: "views.position", sessionId, positions });
  }, [sessionId, saveLayout]);
  return <div ref={viewportElement} className="relative h-full outline-none" data-connecting={connecting ? "" : undefined} onDragOver={onDragOver}
    tabIndex={-1}
    onPaste={event => {
      if (!writable || event.defaultPrevented || isEditable(event.target)) return;
      const items = snapshotDrop(event.clipboardData).filter(item => item.kind === "file" && !item.path && dropCandidates(registry.creations, item).length > 0);
      if (!items.length) return;
      event.preventDefault();
      const bounds = event.currentTarget.getBoundingClientRect();
      onDropItems(items, flow.screenToFlowPosition({ x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }));
    }}
    onDragLeaveCapture={event => {
      // The drag leaves the hit-tested child, not necessarily the canvas itself. Keep the hint only when moving within the canvas.
      if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setDropping(false);
    }} onDrop={onDrop}>
  {dropping && <div className="pointer-events-none absolute inset-2 z-20 flex items-center justify-center rounded-lg border-2 border-dashed border-primary bg-primary/5">
    <p className="type-body">{i18n.formatMessage(workbenchMessages.dropHint)}</p></div>}
  <ReactFlow<ObjectNodeType, WorkbenchEdge>
    proOptions={{ hideAttribution: true }} forceColorMode={scheme} style={handleSizeVariables} nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={linkEdgeTypes} onNodesChange={onNodesChange}
    defaultViewport={session.viewport} minZoom={minZoom} maxZoom={maximumViewportZoom}
    nodesDraggable nodesConnectable={writable} connectionMode={ConnectionMode.Loose} edgesReconnectable={false} isValidConnection={isValidConnection}
    connectionLineType={connectionLineTypes[edgeStyle]} connectionLineComponent={LinkConnectionLine}
    elevateEdgesOnSelect={false}
    onConnect={onConnect} onEdgesChange={onEdgesChange} onEdgesDelete={onEdgesDelete}
    deleteKeyCode={active && focused && writable ? ["Backspace", "Delete"] : null}
    panOnScroll selectionOnDrag panOnDrag={[1]} zoomOnDoubleClick={false}
    onMoveEnd={(event, viewport) => { if (event) void run({ type: "viewport.set", sessionId: session.id, viewport }); }}
  >
    <WorkbenchBackground />
    <WorkbenchFooter><ViewControls sessionId={session.id} run={run} canvas={canvas} objects={visibleIds} /></WorkbenchFooter>
  </ReactFlow></div>;
}

const ViewControls = memo(function ViewControls({ sessionId, run, canvas, objects }: { sessionId: string; run: Run; canvas: WorkbenchCanvas; objects: string[] }) {
  const i18n = useI18n();
  const flow = useReactFlow();
  const selected = useNodesStore(useShallow(state => state.nodes.filter(node => node.selected).map(node => node.id)));
  const move = async (action: () => Promise<boolean>) => {
    await action();
    // Toolbar actions are explicit user operations; programmatic zoom produces no DOM event and must be saved explicitly.
    await run({ type: "viewport.set", sessionId, viewport: flow.getViewport() });
  };
  const resetZoom = () => move(() => flow.zoomTo(1, {
    duration: flow.getZoom() === 1 || matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : fastDuration * 1000,
    ease: zoomResetEase,
  }));
  // All objects are peers: locate the currently selected cards rather than a “main” agent.
  const controls = [
    [i18n.formatMessage(commonMessages.zoomIn), Plus, () => move(() => flow.zoomIn())],
    [i18n.formatMessage(commonMessages.resetZoom), RotateCcw, resetZoom],
    [i18n.formatMessage(commonMessages.zoomOut), Minus, () => move(() => flow.zoomOut())],
    [i18n.formatMessage(commonMessages.fitObjects), Maximize, () => canvas.locateObjects(objects)],
    ...(selected.length ? [[i18n.formatMessage(objectsMessages.focusSelection), Crosshair, () => canvas.locateObjects(selected)] as const] : []),
  ] as const;
  return <div className="surface pointer-events-auto flex flex-col p-0.5">
    {controls.map(([label, Icon, action], index) =>
      <IconButton key={index} label={label} onClick={() => { void action(); }}><Icon /></IconButton>)}
  </div>;
});
