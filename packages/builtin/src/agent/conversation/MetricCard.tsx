import type { ReactNode } from "react";
import { cn, HoverCard, HoverCardContent, HoverCardTrigger } from "@asterism-app/sdk/ui";
import shared from "../../shared/shared.module.css";
import styles from "./blocks.module.css";

/** Read-only measurements: hover or keyboard focus opens a details card; no click action is provided. */
export function MetricCard({ label, icon, value, children }: {
  label: string; icon: ReactNode; value: string; children: ReactNode;
}) {
  return <HoverCard openDelay={300} closeDelay={100}>
    <HoverCardTrigger asChild>
      <span tabIndex={0} role="img" className={cn("type-caption", shared.tabular, styles.metricTrigger)}
        aria-label={`${label} · ${value}`}>
        {icon}<span>{value}</span>
      </span>
    </HoverCardTrigger>
    <HoverCardContent side="top" align="start" sideOffset={6} collisionPadding={8}
      className={cn("nodrag nopan", styles.metricPopover)}>
      {children}
    </HoverCardContent>
  </HoverCard>;
}
