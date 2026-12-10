import type { ComponentProps, ComponentType, ReactNode } from "react";
import { Circle, CircleAlert, CircleCheck, CircleDot, TriangleAlert } from "lucide-react";
import { cn } from "../utils";
import { Badge } from "./badge";
import { Spinner } from "./spinner";

type StatusIconComponent = ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" | "false" }>;

/**
 * The sole entry point for status presentation: each of the five status categories has a fixed icon and token color; business code does not set status colors directly.
 * Color never conveys meaning alone; it always appears with an icon and text.
 */
export type StatusTone = "success" | "warning" | "error" | "progress" | "neutral";

const icons: Record<StatusTone, StatusIconComponent> = { success: CircleCheck, warning: TriangleAlert, error: CircleAlert, progress: CircleDot, neutral: Circle };
const colors: Record<StatusTone, string> = {
  success: "text-success", warning: "text-warning", error: "text-destructive", progress: "text-primary-text", neutral: "text-muted-foreground",
};
const badgeTones = {
  success: "success", warning: "warning", error: "destructive", progress: "default", neutral: "secondary",
} as const satisfies Record<StatusTone, ComponentProps<typeof Badge>["variant"]>;

/**
 * Icons can be replaced for the domain, such as a hand icon when awaiting action; status still determines the color.
 * Progress animates unless still is set; still status describes one moment, such as a snapshot read, rather than live work.
 */
export function StatusIcon({ tone, icon, still = false, className }: { tone: StatusTone; icon?: StatusIconComponent; still?: boolean; className?: string }) {
  if (tone === "progress" && !still) return <Spinner aria-hidden="true" className={cn(colors[tone], "motion-reduce:animate-none", className)} />;
  const Icon = icon ?? icons[tone];
  return <Icon aria-hidden="true" className={cn(colors[tone], className)} />;
}

/** Status markers in lists and titles; icons inherit the foreground color of the corresponding solid surface. still has the same meaning as on StatusIcon. */
export function StatusBadge({ tone, still, children, className, ...props }: Omit<ComponentProps<typeof Badge>, "variant" | "asChild"> & { tone: StatusTone; still?: boolean }) {
  return <Badge {...props} variant={badgeTones[tone]} className={cn("font-normal", className)}><StatusIcon tone={tone} still={still} className="text-current" />{children}</Badge>;
}

/** Inline status descriptions; error text also uses the error color. */
export function StatusText({ tone, icon, children, className }: { tone: StatusTone; icon?: StatusIconComponent; children: ReactNode; className?: string }) {
  return <span className={cn("type-caption inline-flex min-w-0 items-center gap-1.5", tone === "error" && "text-destructive", className)}>
    <StatusIcon tone={tone} icon={icon} className="size-3 shrink-0" /><span className="min-w-0 self-baseline break-words">{children}</span>
  </span>;
}

/**
 * Quiet status metadata in a row: the label alone in its status color, where a badge or icon would outweigh the content it annotates.
 * Typography comes from the surrounding row or the caller.
 */
export function StatusLabel({ tone, children, className }: { tone: StatusTone; children: ReactNode; className?: string }) {
  return <span className={cn(colors[tone], className)}>{children}</span>;
}
