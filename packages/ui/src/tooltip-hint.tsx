import { useRef, useState, type ReactElement, type ReactNode } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";

/**
 * Whether the element or a descendant currently shows an ellipsis: single-line text clipped by `text-overflow: ellipsis`,
 * or clamped lines. Visually hidden text, such as screen-reader suffixes, sets neither and is ignored.
 */
export function textClipped(element: Element | null): boolean {
  if (!element) return false;
  for (const node of [element, ...element.querySelectorAll("*")]) {
    if (!(node instanceof HTMLElement)) continue;
    const style = getComputedStyle(node);
    if (style.textOverflow === "ellipsis" && node.scrollWidth > node.clientWidth) return true;
    if (style.webkitLineClamp !== "none" && style.webkitLineClamp !== "" && node.scrollHeight > node.clientHeight) return true;
  }
  return false;
}

/**
 * A plain-text hint on the existing element; rich previews compose their own tooltip or hover card.
 * `showWhen` is checked each time the hint would open, so a hint that repeats truncated text, using `textClipped`,
 * appears only while the text is actually cut off at the current width.
 */
export function TooltipHint({ content, showWhen, children }: { content?: ReactNode; showWhen?: (trigger: HTMLElement) => boolean; children: ReactElement }) {
  const trigger = useRef<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  if (content == null || content === false || content === "") return children;
  const conditional = showWhen ? { open, onOpenChange: (next: boolean) => setOpen(next && trigger.current !== null && showWhen(trigger.current)) } : {};
  return <Tooltip {...conditional}>
    <TooltipTrigger ref={(node: HTMLElement | null) => { trigger.current = node; }} asChild>{children}</TooltipTrigger>
    <TooltipContent className="whitespace-pre-wrap text-left">
      {/* The arrow stays outside the scroll owner; available height includes the shell's py-1.5 padding. */}
      <div className="max-h-[calc(var(--radix-tooltip-content-available-height)-var(--spacing)*3)] overflow-y-auto">{content}</div>
    </TooltipContent>
  </Tooltip>;
}
