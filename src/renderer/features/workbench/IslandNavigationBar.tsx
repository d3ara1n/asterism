import { useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { AppWindow, Workflow, X } from "lucide-react";
import { TooltipHint, textClipped } from "@asterism-app/ui/tooltip-hint";
import { useTravellingIndicator } from "@asterism-app/ui/travelling-indicator";
import { cn } from "@asterism-app/ui/utils";

import { islandsMessages } from "../../messages/islands";
import { workbenchMessages } from "../../messages/workbench";
import { useI18n } from "../../shared/i18n";
import type { StripIsland } from "../../shared/weave/Screen";
import { islandDisplayLabels } from "./island-navigation";

const activeNavItem = (root: HTMLElement) =>
  root.querySelector<HTMLElement>('[data-slot="island-nav-item"][data-state="active"]');

const labelClipped = (button: HTMLElement) => textClipped(button.querySelector("[data-slot=island-nav-label]"));

/** Width of the edge fade marking islands scrolled out of view in the titlebar strip. */
const edgeFade = 16;

/** Fades clipped edges of the scrollable island bar and maps vertical wheel gestures to horizontal scroll. */
function useHorizontalNav(list: RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const element = list.current;
    if (!element) return;
    const resize = new ResizeObserver(update);
    function update() {
      for (const child of element!.children) resize.observe(child);
      const start = element!.scrollLeft > 1;
      const end = element!.scrollLeft + element!.clientWidth < element!.scrollWidth - 1;
      element!.style.maskImage = start || end
        ? `linear-gradient(to right, ${start ? "transparent" : "#000"}, #000 ${edgeFade}px, #000 calc(100% - ${edgeFade}px), ${end ? "transparent" : "#000"})`
        : "";
    }
    const wheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX) || element.scrollWidth <= element.clientWidth) return;
      event.preventDefault();
      element.scrollLeft += event.deltaY;
    };
    update();
    resize.observe(element);
    const mutation = new MutationObserver(update);
    mutation.observe(element, { childList: true });
    element.addEventListener("scroll", update, { passive: true });
    element.addEventListener("wheel", wheel, { passive: false });
    return () => {
      resize.disconnect(); mutation.disconnect();
      element.removeEventListener("scroll", update);
      element.removeEventListener("wheel", wheel);
    };
  }, [list]);
}

const closeReveal = "opacity-0 group-hover/island:opacity-75 group-has-[:focus-visible]/island:opacity-75 [@media(hover:none)_and_(pointer:coarse)]:opacity-75";

/**
 * Unified island navigation bar for the workbench titlebar: maps 1:1 to the horizontal island strip
 * (collapsible canvas column followed by every open object or plugin island).
 * Clicking an item's body always focuses and reveals that island; the trailing × explicitly closes or hides it.
 */
export function IslandNavigationBar({
  canvasVisible,
  canvasFocused,
  canHideCanvas,
  islands,
  focusedId,
  disabled = false,
  onFocusCanvas,
  onHideCanvas,
  onFocusIsland,
  onCloseIsland,
}: {
  canvasVisible: boolean;
  canvasFocused: boolean;
  canHideCanvas: boolean;
  islands: readonly StripIsland[];
  focusedId: string | null;
  disabled?: boolean;
  onFocusCanvas(): void;
  onHideCanvas(): void;
  onFocusIsland(id: string): void;
  onCloseIsland(id: string): void;
}) {
  const i18n = useI18n();
  const list = useRef<HTMLDivElement>(null);
  const resolved = useMemo(() => islands.map(island => ({
    id: island.id,
    label: i18n.text(island.spec.label),
    description: island.spec.description ? i18n.text(island.spec.description) : undefined,
  })), [islands, i18n]);
  const displayLabels = useMemo(() => islandDisplayLabels(resolved), [resolved]);
  const resolvedById = useMemo(() => new Map(resolved.map(entry => [entry.id, entry])), [resolved]);

  useTravellingIndicator(list, true, activeNavItem);
  useHorizontalNav(list);

  useLayoutEffect(() => {
    const element = list.current;
    const target = element && activeNavItem(element);
    if (!element || !target) return;
    const left = target.offsetLeft - edgeFade, right = target.offsetLeft + target.offsetWidth + edgeFade;
    const behavior = matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    if (left < element.scrollLeft) element.scrollTo({ left, behavior });
    else if (right > element.scrollLeft + element.clientWidth) element.scrollTo({ left: right - element.clientWidth, behavior });
  }, [canvasFocused, focusedId, islands.length]);

  const canvasLabel = i18n.formatMessage(workbenchMessages.canvas);
  const hideCanvasLabel = i18n.formatMessage(workbenchMessages.hideCanvas);
  const showCanvasLabel = i18n.formatMessage(workbenchMessages.showCanvas);

  return <div ref={list}
    className="group/island-nav relative isolate flex h-full min-w-0 items-center gap-0.5 overflow-x-auto px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
    <span aria-hidden="true"
      className="pointer-events-none absolute top-0 left-0 -z-10 rounded-md bg-selected group-data-[indicator-ready=true]/island-nav:transition-[translate,width,height,opacity] group-data-[indicator-ready=true]/island-nav:duration-250 group-data-[indicator-ready=true]/island-nav:ease-(--ease-out)"
      style={{
        translate: "var(--indicator-x, 0px) var(--indicator-y, 0px)",
        width: "var(--indicator-width, 0px)",
        height: "var(--indicator-height, 0px)",
        opacity: "var(--indicator-opacity, 0)",
      }} />

    <div data-slot="island-nav-item" data-state={canvasFocused ? "active" : "inactive"}
      className={cn(
        "group/island relative flex h-6.5 shrink-0 items-center rounded-md text-sm font-medium transition-colors duration-(--motion-fast) ease-(--ease-out)",
        canvasFocused ? "text-selected-foreground"
          : canvasVisible ? "text-foreground/85 hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent/50"
          : "text-muted-foreground hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent/50",
      )}>
      <TooltipHint content={canvasVisible ? canvasLabel : showCanvasLabel}>
        <button type="button" disabled={disabled} aria-current={canvasFocused ? "true" : undefined}
          aria-label={canvasVisible ? canvasLabel : showCanvasLabel}
          onClick={onFocusCanvas}
          className={cn(
            "flex h-full min-w-0 items-center gap-1.5 rounded-md pl-2 text-left outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:opacity-50",
            canvasVisible && canHideCanvas ? "pr-1" : "pr-2",
          )}>
          <Workflow className={cn("size-3.5 shrink-0", !canvasFocused && "text-muted-foreground")} aria-hidden="true" />
          <span data-slot="island-nav-label" className="toolbar-label truncate">{canvasLabel}</span>
        </button>
      </TooltipHint>
      {canvasVisible && canHideCanvas && <TooltipHint content={hideCanvasLabel}>
        <button type="button" disabled={disabled} aria-label={hideCanvasLabel}
          onClick={onHideCanvas}
          className="relative mr-1 inline-flex size-4 shrink-0 items-center justify-center rounded-sm text-current outline-none hover:bg-foreground/10 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50">
          <X className={cn("size-3 transition-opacity duration-(--motion-fast) ease-(--ease-out) hover:opacity-100",
            canvasFocused ? "opacity-75" : closeReveal)} />
        </button>
      </TooltipHint>}
    </div>

    {islands.length > 0 && <span aria-hidden="true" className="mx-0.5 h-3.5 w-px shrink-0 bg-border" />}

    {islands.map(island => {
      const focused = island.id === focusedId;
      const dirty = island.dirty === true;
      const entry = resolvedById.get(island.id);
      const rawLabel = entry?.label ?? "";
      const displayLabel = displayLabels.get(island.id) ?? rawLabel;
      const tooltip = entry?.description && entry.description !== displayLabel ? entry.description : rawLabel;
      const alwaysShowTooltip = Boolean(entry?.description && entry.description !== displayLabel);
      const closeLabel = i18n.formatMessage(islandsMessages.closeIsland, { name: displayLabel });

      return <div key={island.id} data-slot="island-nav-item" data-state={focused ? "active" : "inactive"}
        className={cn(
          "group/island relative flex h-6.5 max-w-44 shrink-0 items-center rounded-md text-sm font-medium transition-colors duration-(--motion-fast) ease-(--ease-out)",
          focused ? "text-selected-foreground"
            : "text-foreground/85 hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent/50",
        )}>
        <TooltipHint content={tooltip} showWhen={alwaysShowTooltip ? undefined : labelClipped}>
          <button type="button" disabled={disabled} aria-current={focused ? "true" : undefined}
            onClick={() => onFocusIsland(island.id)}
            onMouseDown={event => { if (event.button === 1) event.preventDefault(); }}
            onAuxClick={event => { if (event.button === 1 && !disabled) { event.preventDefault(); onCloseIsland(island.id); } }}
            className="flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-md pr-1 pl-2 text-left outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:opacity-50">
            <span className={cn("inline-flex size-3.5 shrink-0 items-center justify-center [&_svg]:size-3.5", !focused && "text-muted-foreground")} aria-hidden="true">
              {island.spec.icon ?? <AppWindow />}
            </span>
            <span data-slot="island-nav-label" className="truncate">{displayLabel}</span>
            {dirty && <span className="sr-only">{i18n.text(islandsMessages.unsaved)}</span>}
          </button>
        </TooltipHint>
        <button type="button" disabled={disabled} aria-label={closeLabel}
          onClick={() => onCloseIsland(island.id)}
          className="relative mr-1 inline-flex size-4 shrink-0 items-center justify-center rounded-sm text-current outline-none hover:bg-foreground/10 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50">
          <X className={cn("size-3 transition-opacity duration-(--motion-fast) ease-(--ease-out) hover:opacity-100",
            dirty || !focused ? closeReveal : "opacity-75")} />
          {dirty && <span aria-hidden="true"
            className="absolute size-1.5 rounded-full bg-current transition-opacity duration-(--motion-fast) ease-(--ease-out) group-hover/island:opacity-0 group-has-[:focus-visible]/island:opacity-0" />}
        </button>
      </div>;
    })}
  </div>;
}
