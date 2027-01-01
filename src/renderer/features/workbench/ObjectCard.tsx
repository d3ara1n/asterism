import type { CardPanelView } from "@asterism-app/sdk/renderer";
import { useNodeId } from "@xyflow/react";
import { ChevronRight } from "lucide-react";
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from "motion/react";
import { memo, useCallback, useEffect, useRef, type ReactElement, type ReactNode } from "react";

import { commonMessages } from "@asterism-app/ui/messages/common";
import { TooltipHint } from "@asterism-app/ui/tooltip-hint";
import { objectsMessages } from "../../messages/objects";
import { useI18n } from "../../shared/i18n";
import { fadeTransition } from "../../shared/weave/motion";
import { Card } from "@asterism-app/ui/ui/card";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { cn } from "@asterism-app/ui/utils";
import type { CardSize } from "@asterism-app/runtime/shared/workbench";
import { useCardActions } from "./context";
import { ObjectSurface } from "./ObjectSurface";
import { host } from "../../host";

/** Card drag handle selector; the canvas recognizes only this, and card content is unaware of dragging. */
export const cardDragHandle = ".card-drag-handle";
export type ViewPatch = { collapsed?: boolean; size?: CardSize | null };

/** Object container on the canvas: adds a drag handle, collapsing, and canvas wheel ownership around the shared shell. */
export const ObjectCard = memo(function ObjectCard({ icon, kind, title, header, actions, controls, panels, collapsed, overview, selected, retiring, onView, renderHeader, children }: {
  icon: ReactNode; kind: string; title: string; header?: ReactNode; actions?: ReactNode; controls?: ReactNode; panels?: readonly CardPanelView[];
  collapsed: boolean; overview: boolean; selected: boolean;
  retiring?: boolean;
  onView: (patch: ViewPatch) => void; renderHeader?: (header: ReactElement) => ReactNode; children: ReactNode;
}) {
  const i18n = useI18n();
  const reducedMotion = useReducedMotion();
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    // React Flow handles wheel during native bubbling; React onWheel runs after the canvas. Intercept wheel events only in the content area.
    const onWheel = (event: WheelEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest("[data-object-content]")) return;
      const zoom = event.ctrlKey || (host.platform === "darwin" && event.metaKey);
      // Preserve the browser's default behavior for ordinary scrolling; events already consumed by internal components are not passed to the canvas.
      if (!zoom || event.defaultPrevented) event.stopPropagation();
    };
    element.addEventListener("wheel", onWheel, { passive: true });
    return () => element.removeEventListener("wheel", onWheel);
  }, []);
  const expand = useCallback(() => onView({ collapsed: false }), [onView]);
  const toggleLabel = collapsed ? i18n.text(commonMessages.expand) : i18n.text(commonMessages.collapse);
  const transition = reducedMotion ? { duration: 0 } : fadeTransition;
  return <Card ref={root} className={cn("relative isolate w-full gap-0 overflow-hidden py-0 shadow-none", !collapsed && "h-full", selected && "border-ring ring-1 ring-ring", retiring && "border-dashed", overview && "border-transparent bg-transparent ring-0")}>
    {/* The title bar still determines the measured height of a folded card in overview. */}
    <motion.div inert={overview} className={cn("card-detail", !collapsed && "h-full")} initial={false} animate={{ opacity: overview ? 0 : 1 }} transition={transition}>
      <ObjectSurface icon={icon} kind={kind} title={title} header={header} panels={panels} collapsed={collapsed} onExpand={expand}
        headerClassName="card-drag-handle cursor-grab active:cursor-grabbing" renderHeader={renderHeader}
        controls={retiring ? actions : <>{actions}{controls}<IconButton label={toggleLabel} aria-expanded={!collapsed} onClick={() => onView({ collapsed: !collapsed })}>
          <motion.span className="flex" initial={false} animate={{ rotate: collapsed ? 0 : 90 }}
            transition={transition}><ChevronRight className="size-3.5" /></motion.span>
        </IconButton></>}>
        {children}
      </ObjectSurface>
    </motion.div>
    <AnimatePresence initial={false}>
      {overview && <CardOverview icon={icon} kind={kind} title={title} collapsed={collapsed} selected={selected} retiring={retiring} />}
    </AnimatePresence>
  </Card>;
});

function CardOverview({ icon, kind, title, collapsed, selected, retiring }: {
  icon: ReactNode; kind: string; title: string; collapsed: boolean; selected: boolean; retiring?: boolean;
}) {
  const id = useNodeId();
  const { canvas } = useCardActions();
  const i18n = useI18n();
  const present = useIsPresent();
  const reducedMotion = useReducedMotion();
  const locate = () => { if (id) void canvas.locateObjects([id], { detail: true }); };
  const label = i18n.formatMessage(objectsMessages.locateObject, { title });
  return <TooltipHint content={label}>
    <motion.button type="button" aria-label={`${kind}: ${label}`} inert={!present}
      data-collapsed={collapsed ? "" : undefined}
      data-selected={selected ? "" : undefined}
      data-retiring={retiring ? "" : undefined}
      className="card-drag-handle card-overview absolute inset-0 flex size-full cursor-grab items-center justify-center overflow-hidden select-none active:cursor-grabbing"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={reducedMotion ? { duration: 0 } : fadeTransition}
      onDoubleClick={locate}
      onKeyDown={event => { if (event.key === "Enter" || event.key === " ") event.stopPropagation(); }}
      onClick={event => { if (event.detail === 0) locate(); }}>
      <span className="card-overview-stage">
        <span className="card-overview-frame">
          <span className="card-overview-sheet">
            <span className="card-overview-mark">
              <span className="card-overview-icon" aria-hidden="true">{icon}</span>
            </span>
            <span className="card-overview-title">{title}</span>
            <span className="card-overview-kind">{kind}</span>
          </span>
        </span>
      </span>
    </motion.button>
  </TooltipHint>;
}
