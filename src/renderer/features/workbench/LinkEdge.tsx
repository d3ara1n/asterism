import {
  ConnectionLineType,
  getBezierPath,
  getSmoothStepPath,
  Position,
  useNodesStore,
  type ConnectionLineComponentProps,
  type Edge,
  type EdgeProps,
} from "@xyflow/react";
import { useSmartEdgePath } from "@tisoap/react-flow-smart-edge";
import { createContext, memo, useContext, useLayoutEffect, useMemo, useRef, type CSSProperties } from "react";

import type { Appearance } from "../../../shared/theme";
import type { ConnectionEdge } from "./connections";
import { nativePathCollision, type ObstacleRect } from "./edge-geometry";
import { useI18n } from "../../shared/i18n";
import { objectsMessages } from "../../messages/objects";

type LinkEdgeType = Edge<ConnectionEdge["data"]>;

export const smoothStepRadius = 12;
export const linkRoutingOptions = { nodePadding: 16, borderRadius: smoothStepRadius };
const obstaclePadding = 12;

/** Visible card rectangles supplied by the workbench so edges prefer native curves whenever unobstructed. */
export const EdgeObstaclesContext = createContext<readonly ObstacleRect[]>([]);

/** Unit normal pointing outward from the card. */
const outward: Record<Position, readonly [number, number]> = {
  [Position.Left]: [-1, 0], [Position.Right]: [1, 0], [Position.Top]: [0, -1], [Position.Bottom]: [0, 1],
};
/**
 * Sole source of endpoint dimensions, read by the stylesheet through CSS variables. xyflow anchors to the outer edge of the positioning box, which straddles the card edge,
 * placing the card boundary half a box width inside the anchor.
 */
const handleBox = 7;
const handleDot = 7;
export const handleSizeVariables = { "--handle-box": `${handleBox}px`, "--handle-dot": `${handleDot}px` } as CSSProperties;
const anchorInset = handleBox / 2;
/** Hollow origin ring radius and center offset outside the card edge so the ring stays unclipped and kisses the border. */
const originRadius = 2.5;
const originOffset = 3.5;
/** Open chevron tip offset outside the card edge, leaving breathing room for the card border and selection ring. */
const arrowOffset = 3;
/** Slender open V chevron, with its tip at the origin and pointing toward +x. */
const headPath = "M-6 -3.75 L0 0 L-6 3.75";

function offset(x: number, y: number, side: Position, distance: number) {
  const [nx, ny] = outward[side];
  return { x: x + nx * distance, y: y + ny * distance };
}

function inwardAngle(side: Position) {
  const [nx, ny] = outward[side];
  return Math.atan2(-ny, -nx) * 180 / Math.PI;
}

function endpointAngle(element: SVGPathElement, at: "start" | "end", fallback: number) {
  const length = element.getTotalLength();
  if (length < 1) return fallback;
  const sample = Math.min(4, length * 0.25);
  const from = element.getPointAtLength(at === "end" ? length - sample : sample);
  const to = element.getPointAtLength(at === "end" ? length : 0);
  if (Math.hypot(to.x - from.x, to.y - from.y) < 0.01) return fallback;
  return Math.atan2(to.y - from.y, to.x - from.x) * 180 / Math.PI;
}

function formatTransform(x: number, y: number, angle: number) {
  return `translate(${x} ${y}) rotate(${angle})`;
}

/**
 * Workbench connection: a restrained hollow origin ring on the source edge and an open chevron pointing into the recipient express link direction.
 * Unobstructed links use native smooth curves; blocked links detour around visible cards with tangent-aligned arrowheads.
 */
function LinkEdge({ id, source, target, kind, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, selected, data, interactionWidth }:
  EdgeProps<LinkEdgeType> & { kind: Appearance["edgeStyle"] }) {
  const i18n = useI18n();
  const obstacles = useContext(EdgeObstaclesContext);
  const related = useNodesStore(({ nodeLookup }) => Boolean(nodeLookup.get(source)?.selected || nodeLookup.get(target)?.selected));
  const holds = data?.links.reduce((total, link) => total + (link.holds ?? 0), 0) ?? 0;
  const mutual = (data?.links.length ?? 0) === 2;
  const sourceEdge = offset(sourceX, sourceY, sourcePosition, -anchorInset);
  const targetEdge = offset(targetX, targetY, targetPosition, -anchorInset);
  const start = offset(sourceEdge.x, sourceEdge.y, sourcePosition, mutual ? arrowOffset : originOffset);
  const end = offset(targetEdge.x, targetEdge.y, targetPosition, arrowOffset);
  const endpoints = { sourceX: start.x, sourceY: start.y, sourcePosition, targetX: end.x, targetY: end.y, targetPosition };
  const [nativePath, nativeX, nativeY] = kind === "default"
    ? getBezierPath(endpoints)
    : getSmoothStepPath({ ...endpoints, borderRadius: kind === "step" ? 0 : smoothStepRadius });
  const { route } = useSmartEdgePath({
    id, source, target, ...endpoints, preset: kind === "default" ? "bezier" : kind, options: linkRoutingOptions,
  });
  const collides = useMemo(() => nativePathCollision(nativePath, source, target, obstaclePadding), [nativePath, source, target]);
  const blocked = useMemo(() => obstacles.some(collides), [obstacles, collides]);
  const [path, labelX, labelY] = blocked && route?.kind === "routed"
    ? [route.svgPathString, route.edgeCenterX, route.edgeCenterY]
    : [nativePath, nativeX, nativeY];

  const defaultSourceAngle = inwardAngle(sourcePosition);
  const defaultTargetAngle = inwardAngle(targetPosition);
  const initialSourceTransform = formatTransform(start.x, start.y, defaultSourceAngle);
  const initialTargetTransform = formatTransform(end.x, end.y, defaultTargetAngle);

  const line = useRef<SVGPathElement>(null);
  const sourceHeadHalo = useRef<SVGPathElement>(null);
  const sourceHead = useRef<SVGPathElement>(null);
  const targetHeadHalo = useRef<SVGPathElement>(null);
  const targetHead = useRef<SVGPathElement>(null);
  const label = useRef<SVGGElement>(null);

  // Align arrowheads to the rendered path's true terminal tangent and place hold badges at arc-length midpoint.
  useLayoutEffect(() => {
    const element = line.current;
    if (!element) return;
    const targetTransform = formatTransform(end.x, end.y, endpointAngle(element, "end", defaultTargetAngle));
    targetHeadHalo.current?.setAttribute("transform", targetTransform);
    targetHead.current?.setAttribute("transform", targetTransform);
    if (mutual) {
      const sourceTransform = formatTransform(start.x, start.y, endpointAngle(element, "start", defaultSourceAngle));
      sourceHeadHalo.current?.setAttribute("transform", sourceTransform);
      sourceHead.current?.setAttribute("transform", sourceTransform);
    }
    if (label.current) {
      const at = element.getPointAtLength(element.getTotalLength() / 2);
      label.current.setAttribute("transform", `translate(${at.x} ${at.y})`);
    }
  }, [path, mutual, holds, start.x, start.y, end.x, end.y, defaultSourceAngle, defaultTargetAngle]);

  const badgeWidth = String(holds).length * 7 + 12;
  return <g className="link-edge" data-selected={selected ? "" : undefined} data-related={related && !selected ? "" : undefined}>
    <path className="link-edge-halo" d={path} />
    {mutual && <path ref={sourceHeadHalo} className="link-edge-head-halo" d={headPath} transform={initialSourceTransform} />}
    <path ref={targetHeadHalo} className="link-edge-head-halo" d={headPath} transform={initialTargetTransform} />
    {selected && <path className="link-edge-glow" d={path} />}
    <path ref={line} className="link-edge-line" d={path} strokeDasharray={holds ? "4 4" : undefined} />
    {selected && !mutual && <path className="link-edge-flow" d={path} />}
    {mutual && <path ref={sourceHead} className="link-edge-head" d={headPath} transform={initialSourceTransform} />}
    <path ref={targetHead} className="link-edge-head" d={headPath} transform={initialTargetTransform} />
    {!mutual && <circle className="link-edge-origin" cx={start.x} cy={start.y} r={originRadius} />}
    {!!holds && <g ref={label} transform={`translate(${labelX} ${labelY})`} role="img" aria-label={i18n.formatMessage(objectsMessages.linkHolds, { count: holds })}>
      <rect className="fill-background stroke-border" x={-badgeWidth / 2} y={-9.5} width={badgeWidth} height={19} rx={9.5} />
      <text className="fill-foreground type-caption" textAnchor="middle" dominantBaseline="central">{holds}</text>
    </g>}
    <path className="react-flow__edge-interaction" d={path} fill="none" strokeOpacity={0} strokeWidth={interactionWidth} />
  </g>;
}

/** Drag-to-connect preview matching the workbench's hollow origin ring and open chevron language. */
export function LinkConnectionLine({
  fromX, fromY, fromPosition, toX, toY, toPosition, connectionLineType, connectionStatus,
}: ConnectionLineComponentProps) {
  const sourceEdge = offset(fromX, fromY, fromPosition, -anchorInset);
  const start = offset(sourceEdge.x, sourceEdge.y, fromPosition, originOffset);
  const endpoints = {
    sourceX: start.x, sourceY: start.y, sourcePosition: fromPosition,
    targetX: toX, targetY: toY, targetPosition: toPosition,
  };
  const [path] = connectionLineType === ConnectionLineType.Bezier
    ? getBezierPath(endpoints)
    : getSmoothStepPath({ ...endpoints, borderRadius: connectionLineType === ConnectionLineType.Step ? 0 : smoothStepRadius });
  const fallbackAngle = Math.atan2(toY - start.y, toX - start.x) * 180 / Math.PI;
  const line = useRef<SVGPathElement>(null);
  const head = useRef<SVGPathElement>(null);
  useLayoutEffect(() => {
    const element = line.current;
    if (!element || !head.current) return;
    const angle = endpointAngle(element, "end", fallbackAngle);
    head.current.setAttribute("transform", formatTransform(toX, toY, angle));
  }, [path, toX, toY, fallbackAngle]);

  return <g className="link-connection" data-status={connectionStatus ?? undefined}>
    <path className="link-edge-halo" d={path} />
    {connectionStatus === "valid" && <path className="link-edge-glow" d={path} />}
    <path ref={line} className="link-connection-line" d={path} />
    <path ref={head} className="link-connection-head" d={headPath} transform={formatTransform(toX, toY, fallbackAngle)} />
    <circle className="link-connection-origin" cx={start.x} cy={start.y} r={originRadius} />
  </g>;
}

const MemoLinkEdge = memo(LinkEdge);
/** Register one edge type per connection style, sharing the component itself. */
export const linkEdgeTypes = {
  default: (props: EdgeProps<LinkEdgeType>) => <MemoLinkEdge {...props} kind="default" />,
  step: (props: EdgeProps<LinkEdgeType>) => <MemoLinkEdge {...props} kind="step" />,
  smoothstep: (props: EdgeProps<LinkEdgeType>) => <MemoLinkEdge {...props} kind="smoothstep" />,
} satisfies Record<Appearance["edgeStyle"], unknown>;
