import type { ComponentProps } from "react";
import { cn } from "../utils";
import { Badge } from "./badge";

/** Center the digits themselves, without reserving the surrounding label's descender space. */
export function CountBadge({ count, variant = "secondary", className }: {
  count: number;
  variant?: ComponentProps<typeof Badge>["variant"];
  className?: string;
}) {
  return <Badge variant={variant} className={cn(
    "min-h-4.5 min-w-4.5 border-0 px-1 py-0 text-[0.6875rem] leading-none tabular-nums",
    className,
  )}>
    <span className="[text-box:trim-both_cap_alphabetic]">{count}</span>
  </Badge>;
}
