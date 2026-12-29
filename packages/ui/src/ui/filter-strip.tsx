import type { ComponentProps, ReactNode } from "react";
import { cn } from "../utils";
import { SearchInput } from "./search-input";
import { SelectTrigger, SelectValue } from "./select";

/** Search and optional selects share one surface directly on the window material. */
export function FilterStrip({ className, children, ...search }: Omit<ComponentProps<typeof SearchInput>, "variant"> & {
  className?: string;
  children?: ReactNode;
}) {
  return <div className={cn(
    "flex min-w-0 items-center rounded-lg bg-foreground/[0.04] focus-within:bg-foreground/[0.06] dark:bg-foreground/[0.06]",
    className,
  )}>
    <div className="w-44 min-w-0 grow"><SearchInput variant="inline" {...search} /></div>
    {children}
  </div>;
}

export function FilterSelectTrigger({ label, icon, className }: { label: string; icon?: ReactNode; className?: string }) {
  return <>
    <span aria-hidden="true" className="h-4 w-px shrink-0 bg-border" />
    <SelectTrigger size="sm" aria-label={label} className={cn(
      "w-auto gap-1.5 border-0 bg-transparent shadow-none hover:bg-foreground/5 dark:bg-transparent dark:hover:bg-foreground/5",
      className,
    )}>
      {icon}<SelectValue />
    </SelectTrigger>
  </>;
}
