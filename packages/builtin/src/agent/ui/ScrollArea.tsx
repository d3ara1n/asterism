import type { AgentScrollAreaProps } from "@asterism-app/builtin-api/renderer";
import { ScrollArea as OverlayScrollArea, cn } from "@asterism-app/sdk/ui";
import styles from "./agent-ui.module.css";

/** Sizing belongs to the frame; the public div ref and events address the scrolling viewport. */
export function ScrollArea({ axis = "vertical", className, style, ref, children, ...props }: AgentScrollAreaProps) {
  return <OverlayScrollArea orientation={axis} className={cn(styles.overlayScrollArea, className)} style={style}
    viewportRef={ref} viewportProps={props} contentClassName={styles.overlayScrollContent}>
    {children}
  </OverlayScrollArea>;
}
