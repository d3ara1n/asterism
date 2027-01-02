import { RendererCardPresentationProvider } from "@asterism-app/sdk/renderer";
import { TooltipHint } from "@asterism-app/ui/tooltip-hint";
import { Handle, NodeResizeControl, Position, useEqualSelector, useInternalNodes, useNodeConnections, useUpdateNodeInternals, useViewportStore, type Node, type NodeProps } from "@xyflow/react";
import { Grip, SquareArrowLeftEnter, SquareArrowRightExit } from "lucide-react";
import { memo, useCallback, useEffect, useRef } from "react";

import { maximumCardDimension, objectIslandId, type WorkbenchObject } from "@asterism-app/runtime/shared/workbench";
import { objectsMessages } from "../../messages/objects";
import { useI18n } from "../../shared/i18n";
import { Button } from "@asterism-app/ui/ui/button";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { layoutPorts, samePorts } from "./connections";
import { useCardActions } from "./context";
import { useIslandOpen } from "../../shared/weave/Weave";
import { minimumCardHeight, minimumCardWidth } from "./layout";
import { ObjectActions } from "./ObjectActions";
import { ObjectCard, type ViewPatch } from "./ObjectCard";
import { ObjectViewProvider, useObjectView } from "./object-view";
import { cardPresentation } from "./viewport";
import { useModuleViews } from "../../modules/views";
import { Spinner } from "@asterism-app/ui/ui/spinner";

export type ObjectNodeType = Node<{
  object: WorkbenchObject; collapsed: boolean;
}, "object">;

/** Neighbor movement affects the handles, not card content. */
export const ObjectNode = memo(function ObjectNode({
  id, data, selected, width, height, positionAbsoluteX: x, positionAbsoluteY: y, isConnectable,
}: NodeProps<ObjectNodeType>) {
  const connections = useNodeConnections();
  const { active } = useCardActions();
  const bounds = { x, y, width: width ?? 0, height: height ?? 0 };
  const presentation = useViewportStore(state => cardPresentation(bounds, state));
  const overview = presentation === "overview";
  const neighbors = useInternalNodes(connections.map(edge => edge.source === id ? edge.target : edge.source));
  const ports = useEqualSelector((items: typeof neighbors) =>
    layoutPorts({ id, position: { x, y }, width, height }, items, connections), samePorts)(neighbors);
  const updateNodeInternals = useUpdateNodeInternals();
  // React Flow's shared ResizeObserver measures all handles on mount and resize.
  // Moving a handle inside an unchanged box needs an explicit measurement.
  const previousPorts = useRef(ports);
  useEffect(() => {
    if (previousPorts.current === ports) return;
    previousPorts.current = ports;
    updateNodeInternals(id);
  }, [id, ports, updateNodeInternals]);
  return <>
    {/* Loose mode determines direction from the drag origin; the backend projection identifies valid receivers. */}
    {ports.map(port => <Handle key={port.id} id={port.id} type="source"
      position={port.side}
      style={port.side === Position.Left || port.side === Position.Right ? { top: `${port.offset * 100}%` } : { left: `${port.offset * 100}%` }}
      isConnectable={isConnectable} isConnectableEnd={data.object.receivesLinks} />)}
    {data.object.retiring ? <RetiringObject data={data} overview={overview} />
      : <RendererCardPresentationProvider value={active && presentation === "detail"}>
        <ObjectViewProvider object={data.object}>
          <ObjectNodeContent id={id} data={data} selected={selected} overview={overview} />
        </ObjectViewProvider>
      </RendererCardPresentationProvider>}
  </>;
});

/** Removed resources retain only a status shell while their previous instance finishes work. */
function RetiringObject({ data, overview }: { data: ObjectNodeType["data"]; overview: boolean }) {
  const i18n = useI18n();
  const descriptor = useModuleViews().resource(data.object.kind);
  return <ObjectCard title={data.object.title} icon={descriptor.icon} kind={i18n.text(descriptor.label)}
    collapsed={data.collapsed} overview={overview} selected={false} retiring actions={<Spinner />} onView={() => {}}>
    <div className="flex flex-1 items-center justify-center gap-2 p-4" role="status">
      <p className="type-caption">{i18n.text(objectsMessages.resourceRetiring)}</p>
    </div>
  </ObjectCard>;
}

/**
 * Card content: the workbench owns the frame, and modules provide content through projections; raw data remains viewable when a module is missing.
 * While the object's island is open, content lives there; the card retains view actions and shows only a notice in its content area.
 *
 * Only the overview boundary affects content; dragging and continuous zoom leave the memoized props stable.
 */
const ObjectNodeContent = memo(function ObjectNodeContent({ id, data, selected, overview }: {
  id: string; data: ObjectNodeType["data"]; selected: boolean; overview: boolean;
}) {
  const i18n = useI18n();
  const { object, collapsed } = data;
  const { openObject, closeObject, run, sessionId } = useCardActions();
  const opened = useIslandOpen(objectIslandId(object.id));
  const content = useObjectView();
  const onObjectView = useCallback((patch: ViewPatch) => {
    void run({ type: "view.set", sessionId, objectId: id, ...patch });
  }, [run, sessionId, id]);
  return <>
    <ObjectActions object={object} appearance={content.view} onView={onObjectView}>{(menuTrigger, renderHeader) => <ObjectCard renderHeader={renderHeader} title={object.title} collapsed={collapsed} selected={selected} onView={onObjectView}
      icon={content.icon} kind={content.kind} overview={overview}
      panels={opened ? undefined : content.panels}
      header={opened ? undefined : content.header}
      actions={menuTrigger}
      controls={opened ? undefined : <IconButton label={i18n.text(objectsMessages.openInIsland)}
        onMouseDown={event => { if (event.button === 1) event.preventDefault(); }}
        onAuxClick={event => {
          if (event.button !== 1) return;
          event.preventDefault();
          openObject(object.id, event.currentTarget, { focus: false });
        }}
        onClick={event => {
          const focus = !(event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey);
          openObject(object.id, event.currentTarget, { focus });
        }}>
        <SquareArrowRightExit />
      </IconButton>}>
      {opened
        ? <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="type-caption">{i18n.text(objectsMessages.openedInIsland)}</p>
          <Button variant="outline" size="sm" onClick={() => closeObject(object.id)}><SquareArrowLeftEnter />{i18n.text(objectsMessages.returnToCard)}</Button>
        </div>
        : content.body}
    </ObjectCard>}</ObjectActions>
    {selected && !collapsed && !overview && <div className="contents"
      onDoubleClick={event => { event.stopPropagation(); onObjectView({ size: null }); }}>
      <NodeResizeControl position="bottom-right"
        className="object-resize-handle nopan" minWidth={content.view.minWidth ?? minimumCardWidth}
        minHeight={content.view.minHeight ?? minimumCardHeight} maxWidth={maximumCardDimension} maxHeight={maximumCardDimension}>
        <TooltipHint content={i18n.text(objectsMessages.resizeCard)}>
          <span className="flex size-full items-center justify-center"><Grip className="size-2.5" aria-hidden="true" /></span>
        </TooltipHint>
      </NodeResizeControl>
    </div>}
  </>;
});
