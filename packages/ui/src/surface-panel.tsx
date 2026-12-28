import type { ReactNode } from "react";
import { Card } from "./ui/card";
import { cn } from "./utils";

/**
 * A headed surface panel: a card shell with a header row ("forehead") and a concentrically nested inset sheet.
 * On the window material the shell keeps its edge; embedded inside another sheet it becomes a borderless tone group.
 */
export function SurfacePanel({
  title,
  icon,
  count,
  actions,
  embedded = false,
  busy,
  className,
  bodyClassName,
  children,
}: {
  title: ReactNode;
  icon?: ReactNode;
  count?: ReactNode;
  actions?: ReactNode;
  embedded?: boolean;
  busy?: boolean;
  className?: string;
  bodyClassName?: string;
  children: ReactNode;
}) {
  return <Card className={cn("min-w-0 gap-0 overflow-hidden bg-card-shell py-0 shadow-none", embedded && "border-0", className)}>
    <header className="surface-header flex min-h-9 shrink-0 items-center gap-2 py-1 pr-2 pl-3">
      {icon && <span aria-hidden="true" className="flex size-4 shrink-0 items-center justify-center [&_svg]:size-4">{icon}</span>}
      <h2 className="type-section min-w-0 flex-1 truncate">{title}</h2>
      {count !== undefined && <span className="type-caption shrink-0 px-1 tabular-nums">{count}</span>}
      {actions && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
    </header>
    <div className={cn("surface-inset relative mx-1 mb-1 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-inset", bodyClassName)}
      aria-busy={busy || undefined}>
      {children}
    </div>
  </Card>;
}
