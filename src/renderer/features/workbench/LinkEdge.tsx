import {
  BaseEdge, getBezierPath, getSmoothStepPath, Position, useNode,
  type ConnectionLineComponentProps, type EdgeProps,
} from "@xyflow/react";
import { memo, type CSSProperties } from "react";
import { useI18n } from "../../shared/i18n";
import { objectsMessages } from "../../messages/objects";
import type { WorkbenchEdge } from "./connections";

export const smoothStepRadius = 12;
const handleBox = 7;
export const handleSizeVariables = { "--handle-box": `${handleBox}px` } as CSSProperties;
const headPath = "M-6 -3.75 L0 0 L-6 3.75";
const inward = { [Position.Left]: 0, [Position.Right]: 180, [Position.Top]: 90, [Position.Bottom]: -90 };

function transform(x: number, y: number, side: Position) {
  return `translate(${x} ${y}) rotate(${inward[side]})`;
}

function linkPath(type: string | undefined, endpoints: Parameters<typeof getBezierPath>[0]) {
  return type === "step" || type === "smoothstep"
    ? getSmoothStepPath({ ...endpoints, borderRadius: type === "step" ? 0 : smoothStepRadius })
    : getBezierPath(endpoints);
}

/** Native edge coordinates already sit on the outer edge of the handle. */
const LinkEdge = memo(function LinkEdge({ id, source, target, type, sourceX, sourceY, targetX, targetY,
  sourcePosition, targetPosition, selected, data, interactionWidth }: EdgeProps<WorkbenchEdge>) {
  const i18n = useI18n();
  const from = useNode(source);
  const to = useNode(target);
  const related = from?.selected || to?.selected;
  const holds = data?.links[0]?.holds;
  const mutual = data?.links.length === 2;
  const [path, labelX, labelY] = linkPath(type, { sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition });
  const start = transform(sourceX, sourceY, sourcePosition);
  const end = transform(targetX, targetY, targetPosition);
  const badgeWidth = String(holds).length * 7 + 12;
  return <g className="link-edge" data-selected={selected ? "" : undefined} data-related={related && !selected ? "" : undefined}>
    <path className="link-edge-halo" d={path} />
    {mutual && <path className="link-edge-head-halo" d={headPath} transform={start} />}
    <path className="link-edge-head-halo" d={headPath} transform={end} />
    {selected && <path className="link-edge-glow" d={path} />}
    <BaseEdge id={id} className="link-edge-line" path={path} strokeDasharray={holds ? "4 4" : undefined} interactionWidth={interactionWidth} />
    {selected && !mutual && <path className="link-edge-flow" d={path} />}
    {mutual ? <path className="link-edge-head" d={headPath} transform={start} />
      : <circle className="link-edge-origin" cx={sourceX} cy={sourceY} r={2.5} />}
    <path className="link-edge-head" d={headPath} transform={end} />
    {!!holds && <g transform={`translate(${labelX} ${labelY})`} role="img" aria-label={i18n.formatMessage(objectsMessages.linkHolds, { count: holds })}>
      <rect className="fill-background stroke-border" x={-badgeWidth / 2} y={-9.5} width={badgeWidth} height={19} rx={9.5} />
      <text className="fill-foreground type-caption" textAnchor="middle" dominantBaseline="central">{holds}</text>
    </g>}
  </g>;
});

export const linkEdgeTypes = { default: LinkEdge, step: LinkEdge, smoothstep: LinkEdge };

/** Connection previews start at handle centers, unlike committed edges. */
export function LinkConnectionLine({ fromX, fromY, fromPosition, toX, toY, toPosition, connectionLineType, connectionStatus }: ConnectionLineComponentProps) {
  const offset = handleBox / 2;
  const sourceX = fromX + (fromPosition === Position.Left ? -offset : fromPosition === Position.Right ? offset : 0);
  const sourceY = fromY + (fromPosition === Position.Top ? -offset : fromPosition === Position.Bottom ? offset : 0);
  const [path] = linkPath(connectionLineType, {
    sourceX, sourceY, sourcePosition: fromPosition, targetX: toX, targetY: toY, targetPosition: toPosition,
  });
  return <g className="link-connection" data-status={connectionStatus ?? undefined}>
    <path className="link-edge-halo" d={path} />
    {connectionStatus === "valid" && <path className="link-edge-glow" d={path} />}
    <path className="link-connection-line" d={path} />
    <path className="link-connection-head" d={headPath} transform={transform(toX, toY, toPosition)} />
    <circle className="link-connection-origin" cx={sourceX} cy={sourceY} r={2.5} />
  </g>;
}
