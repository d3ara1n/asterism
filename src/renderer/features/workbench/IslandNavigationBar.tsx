import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Reorder } from "motion/react";
import { AppWindow, Check, ChevronDown, CornerUpLeft, EyeOff, LocateFixed, Workflow, X } from "lucide-react";
import { filterCommandLabels } from "@asterism-app/ui/command-filter";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { TooltipHint, textClipped } from "@asterism-app/ui/tooltip-hint";
import { useTravellingIndicator } from "@asterism-app/ui/travelling-indicator";
import { ActionMenu, ActionMenuContent, ActionMenuItem, ActionMenuSeparator, ActionMenuTarget } from "@asterism-app/ui/ui/action-menu";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@asterism-app/ui/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@asterism-app/ui/ui/popover";
import { cn } from "@asterism-app/ui/utils";

import { islandsMessages } from "../../messages/islands";
import { workbenchMessages } from "../../messages/workbench";
import { useI18n } from "../../shared/i18n";
import { IslandArrangementItems } from "../../shared/weave/IslandMenu";
import { batchCloseTargets, closure, closureOf, ownerChain } from "../../shared/weave/model";
import { mediumWidth, type StripIsland } from "../../shared/weave/Screen";
import { islandDisplayLabels } from "./island-navigation";

const navItemSelector = '[data-slot="island-nav-item"]';
const activeNavItem = (root: HTMLElement) =>
  root.querySelector<HTMLElement>(`${navItemSelector}[data-state="active"]`);

const labelClipped = (button: HTMLElement) => textClipped(button.querySelector("[data-slot=island-nav-label]"));

/** Width of the edge fade marking islands scrolled out of view in the titlebar strip. */
const edgeFade = 16;

/**
 * Fades clipped edges of the scrollable island list, maps vertical wheel gestures to horizontal scroll,
 * and reports how many islands are not fully in view.
 */
function useHorizontalNav(list: RefObject<HTMLDivElement | null>, onHiddenChange: (count: number) => void) {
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
      const view = element!.getBoundingClientRect();
      let hidden = 0;
      for (const item of element!.querySelectorAll(navItemSelector)) {
        const rect = item.getBoundingClientRect();
        if (rect.left < view.left - 1 || rect.right > view.right + 1) hidden++;
      }
      onHiddenChange(hidden);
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
  }, [list, onHiddenChange]);
}

const closeReveal = "opacity-0 group-hover/island:opacity-75 group-has-[:focus-visible]/island:opacity-75 [@media(hover:none)_and_(pointer:coarse)]:opacity-75";
const itemTone = "text-foreground/85 hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent/50";
const closeButton = "inline-flex size-4 shrink-0 items-center justify-center rounded-sm text-current outline-none hover:bg-foreground/10 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50";

interface ResolvedIsland {
  readonly id: string;
  readonly label: string;
  readonly displayLabel: string;
  readonly description?: string;
  readonly icon?: ReactNode;
  readonly dirty: boolean;
  readonly size: number | null;
  readonly medium: number;
  /** The ordinary island that opened this one, if it is still open. */
  readonly opener: string | null;
  /** Object shown by an object island, for locating its card. */
  readonly objectId?: string;
}

/** Operations the bar requests on the strip; the owner applies them to the session's islands. */
export interface IslandNavigationActions {
  focusCanvas(): void;
  hideCanvas(): void;
  focus(id: string): void;
  close(id: string): void;
  /** Close several islands at once, together with the islands they opened. */
  closeMany(ids: readonly string[]): void;
  /** Move an island to an index of the order and focus it. */
  move(id: string, index: number): void;
  resize(id: string, size: number | null): void;
  /** Present while the canvas is shown: locate an object's card on it. */
  locateObject?: (objectId: string) => void;
}

/**
 * Unified island navigation bar for the workbench titlebar: maps 1:1 to the horizontal island strip
 * (collapsible canvas column followed by every open object or plugin island).
 * The canvas stays pinned at the start; island items shrink toward their icons as space runs out, then the list scrolls
 * and a trailing menu lists every island. Clicking an item's body always focuses and reveals that island;
 * the trailing × explicitly closes or hides it. Items reorder by dragging (committed on release) or Alt+Arrow keys,
 * and their context menu offers the island's size, position, and close actions. While a close action is pointed at,
 * every island it would close together is marked.
 */
export function IslandNavigationBar({ canvasVisible, canvasFocused, canHideCanvas, islands, focusedId, disabled = false, actions }: {
  canvasVisible: boolean;
  canvasFocused: boolean;
  canHideCanvas: boolean;
  islands: readonly StripIsland[];
  focusedId: string | null;
  disabled?: boolean;
  actions: IslandNavigationActions;
}) {
  const i18n = useI18n();
  const list = useRef<HTMLDivElement>(null);
  const [hidden, setHidden] = useState(0);
  const [closing, setClosing] = useState<ReadonlySet<string> | null>(null);
  const resolved = useMemo<ResolvedIsland[]>(() => {
    const entries = islands.map(island => ({
      id: island.id,
      label: i18n.text(island.spec.label),
      description: island.spec.description ? i18n.text(island.spec.description) : undefined,
    }));
    const displayLabels = islandDisplayLabels(entries);
    return entries.map((entry, index) => {
      const island = islands[index]!;
      const restore = island.spec.restore;
      return {
        ...entry,
        displayLabel: displayLabels.get(entry.id) ?? entry.label,
        icon: island.spec.icon,
        dirty: island.dirty === true,
        size: island.size,
        medium: mediumWidth(island.spec.width),
        opener: ownerChain(islands, island.id)[0] ?? null,
        objectId: restore?.kind === "object" ? restore.objectId : undefined,
      };
    });
  }, [islands, i18n]);
  const byId = useMemo(() => new Map(resolved.map(island => [island.id, island])), [resolved]);

  // Dragging previews the order here only; releasing commits it to the strip once.
  const [drag, setDrag] = useState<{ id: string; order: readonly string[] } | null>(null);
  const dragRef = useRef(drag);
  dragRef.current = drag;
  const ids = resolved.map(island => island.id);
  const dragValid = drag !== null && drag.order.length === ids.length && drag.order.every(id => byId.has(id));
  const order = dragValid ? drag.order : ids;
  // Escape abandons the drag: later reorder reports are ignored and the release commits nothing.
  const dragging = drag !== null;
  useEffect(() => {
    if (!dragging) return;
    const cancel = (event: KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); setDrag(null); } };
    window.addEventListener("keydown", cancel, true);
    return () => window.removeEventListener("keydown", cancel, true);
  }, [dragging]);

  useTravellingIndicator(list, true, activeNavItem);
  useHorizontalNav(list, setHidden);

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
  const preview = (targets: readonly string[] | null) => setClosing(targets && targets.length > 0 ? new Set(targets) : null);

  return <div className="flex h-full min-w-0 items-center gap-0.5 px-1">
    {/* Pinned outside the scrolling list: the session root stays reachable however many islands are open. */}
    <ActionMenu modal={false}>
      <ActionMenuTarget asChild disabled={disabled}>
        <div data-slot="island-nav-item" data-state={canvasFocused ? "active" : "inactive"}
          className={cn(
            "group/island relative flex h-6.5 shrink-0 items-center rounded-md text-sm font-medium transition-colors duration-(--motion-fast) ease-(--ease-out)",
            canvasFocused ? "bg-selected text-selected-foreground"
              : canvasVisible ? itemTone
              : "text-muted-foreground hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent/50",
          )}>
          <TooltipHint content={canvasVisible ? canvasLabel : showCanvasLabel}>
            <button type="button" disabled={disabled} aria-current={canvasFocused ? "true" : undefined} data-action-menu-primary=""
              aria-label={canvasVisible ? canvasLabel : showCanvasLabel}
              onClick={actions.focusCanvas}
              className={cn(
                "flex h-full min-w-0 items-center gap-1.5 rounded-md pl-2 text-left outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:opacity-50",
                canvasVisible && canHideCanvas ? "pr-1" : "pr-2",
              )}>
              <Workflow className={cn("size-3.5 shrink-0", !canvasFocused && "text-muted-foreground")} aria-hidden="true" />
              <span className="toolbar-label truncate">{canvasLabel}</span>
            </button>
          </TooltipHint>
          {canvasVisible && canHideCanvas && <TooltipHint content={hideCanvasLabel}>
            <button type="button" disabled={disabled} aria-label={hideCanvasLabel} onClick={actions.hideCanvas} className={cn(closeButton, "relative mr-1")}>
              <X className={cn("size-3 transition-opacity duration-(--motion-fast) ease-(--ease-out) hover:opacity-100",
                canvasFocused ? "opacity-75" : closeReveal)} />
            </button>
          </TooltipHint>}
        </div>
      </ActionMenuTarget>
      <ActionMenuContent>
        {canvasVisible
          ? <ActionMenuItem disabled={!canHideCanvas} onSelect={actions.hideCanvas}><EyeOff />{hideCanvasLabel}</ActionMenuItem>
          : <ActionMenuItem onSelect={actions.focusCanvas}><Workflow />{showCanvasLabel}</ActionMenuItem>}
      </ActionMenuContent>
    </ActionMenu>

    {islands.length > 0 && <span aria-hidden="true" className="mx-0.5 h-3.5 w-px shrink-0 bg-border" />}

    <Reorder.Group ref={list} as="div" axis="x" layoutScroll values={order as string[]}
      onReorder={next => { if (dragRef.current) setDrag({ id: dragRef.current.id, order: next }); }}
      className="group/island-nav relative isolate flex h-full min-w-0 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      <span aria-hidden="true"
        className="pointer-events-none absolute top-0 left-0 -z-10 rounded-md bg-selected group-data-[indicator-ready=true]/island-nav:transition-[translate,width,height,opacity] group-data-[indicator-ready=true]/island-nav:duration-250 group-data-[indicator-ready=true]/island-nav:ease-(--ease-out)"
        style={{
          translate: "var(--indicator-x, 0px) var(--indicator-y, 0px)",
          width: "var(--indicator-width, 0px)",
          height: "var(--indicator-height, 0px)",
          // The dragged item carries its own fill; the indicator would trail its old slot.
          opacity: drag ? 0 : "var(--indicator-opacity, 0)",
        }} />
      {order.map((id, index) => {
        const island = byId.get(id)!;
        return <IslandNavItem key={id} island={island} index={index} count={order.length} islands={islands}
          focused={id === focusedId} disabled={disabled} dragging={drag?.id === id} closing={closing?.has(id) === true}
          actions={actions} onPreview={preview}
          onDragStart={() => setDrag({ id, order: ids })}
          onDragEnd={() => {
            const current = dragRef.current;
            setDrag(null);
            if (!current || current.id !== id) return;
            const target = current.order.indexOf(id);
            if (target >= 0 && target !== ids.indexOf(id)) actions.move(id, target);
          }} />;
      })}
    </Reorder.Group>

    {hidden > 0 && <IslandOverflowMenu hidden={hidden} islands={resolved} focusedId={focusedId} disabled={disabled} onFocusIsland={actions.focus} />}
  </div>;
}

/**
 * One island in the scrolling list. Inactive items shrink with the list down to their icon; the focused item keeps its label.
 * The close control overlays the trailing edge (fading the label beneath it) so it costs no width, and it is omitted
 * once an item is too narrow to show it beside the icon; middle-click still closes.
 */
function IslandNavItem({ island, index, count, islands, focused, disabled, dragging, closing, actions, onPreview, onDragStart, onDragEnd }: {
  island: ResolvedIsland; index: number; count: number; islands: readonly StripIsland[];
  focused: boolean; disabled: boolean; dragging: boolean; closing: boolean;
  actions: IslandNavigationActions;
  onPreview(targets: readonly string[] | null): void;
  onDragStart(): void; onDragEnd(): void;
}) {
  const i18n = useI18n();
  const { id, dirty, displayLabel, label, description } = island;
  const tooltip = description && description !== displayLabel ? description : label;
  const alwaysShowTooltip = Boolean(description && description !== displayLabel);
  const closeLabel = i18n.formatMessage(islandsMessages.closeIsland, { name: displayLabel });
  /** Mark the islands a close would take along; a lone island needs no mark. */
  const previewClose = () => { const affected = closure(islands, id); onPreview(affected.length > 1 ? affected : null); };
  const clearPreview = () => onPreview(null);
  const others = batchCloseTargets(islands, id, "others");
  const right = batchCloseTargets(islands, id, "right");
  const opener = island.opener === null ? undefined : islands.find(item => item.id === island.opener);
  const locateObject = actions.locateObject;

  return <ActionMenu modal={false} onOpenChange={open => { if (!open) clearPreview(); }}>
    <ActionMenuTarget asChild disabled={disabled}>
      <Reorder.Item as="div" value={id} layout="position" tabIndex={undefined} dragListener={!disabled}
        onDragStart={onDragStart} onDragEnd={onDragEnd}
        data-slot="island-nav-item" data-state={focused ? "active" : "inactive"}
        className={cn(
          "group/island relative flex h-6.5 max-w-44 min-w-7.5 items-center rounded-md text-sm font-medium transition-colors duration-(--motion-fast) ease-(--ease-out)",
          focused ? "shrink-0 text-selected-foreground" : cn("shrink", itemTone),
          dragging && (focused ? "bg-selected shadow-sm" : "bg-accent text-accent-foreground shadow-sm"),
          closing && "bg-destructive/10 text-destructive hover:bg-destructive/10 hover:text-destructive dark:bg-destructive/20 dark:hover:bg-destructive/20",
        )}>
        <TooltipHint content={tooltip} showWhen={alwaysShowTooltip ? undefined : labelClipped}>
          <button type="button" disabled={disabled} aria-current={focused ? "true" : undefined} data-action-menu-primary=""
            onClick={() => actions.focus(id)}
            onMouseDown={event => { if (event.button === 1) event.preventDefault(); }}
            onAuxClick={event => { if (event.button === 1 && !disabled) { event.preventDefault(); actions.close(id); } }}
            onKeyDown={event => {
              if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
              event.preventDefault();
              actions.move(id, index + (event.key === "ArrowLeft" ? -1 : 1));
            }}
            className={cn(
              "flex h-full min-w-0 flex-1 items-center gap-1.5 overflow-hidden rounded-md pl-2 text-left outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:opacity-50",
              focused ? "pr-6" : "pr-2",
            )}>
            <span className={cn("inline-flex size-3.5 shrink-0 items-center justify-center [&_svg]:size-3.5", !focused && !closing && "text-muted-foreground")} aria-hidden="true">
              {island.icon ?? <AppWindow />}
            </span>
            <span data-slot="island-nav-label"
              className={cn("min-w-0 truncate", !focused && (dirty ? "island-nav-label-fade"
                : "group-hover/island:island-nav-label-fade group-has-[:focus-visible]/island:island-nav-label-fade"))}>
              {displayLabel}
            </span>
            {dirty && <span className="sr-only">{i18n.text(islandsMessages.unsaved)}</span>}
          </button>
        </TooltipHint>
        {/* Sized to the item and out of flow, so querying its width never feeds back into the item's own size. */}
        <span className="pointer-events-none absolute inset-0 @container">
          <button type="button" disabled={disabled} aria-label={closeLabel} onClick={() => actions.close(id)}
            onPointerEnter={previewClose} onPointerLeave={clearPreview} onFocus={previewClose} onBlur={clearPreview}
            className={cn(closeButton, "pointer-events-auto absolute top-1/2 right-1 -translate-y-1/2", !focused && "@max-[2.75rem]:hidden")}>
            <X className={cn("size-3 transition-opacity duration-(--motion-fast) ease-(--ease-out) hover:opacity-100",
              dirty || !focused ? closeReveal : "opacity-75")} />
          </button>
          {dirty && <span aria-hidden="true"
            className="absolute top-1/2 right-2.25 size-1.5 -translate-y-1/2 rounded-full bg-current transition-opacity duration-(--motion-fast) ease-(--ease-out) @min-[2.75rem]:group-hover/island:opacity-0 @min-[2.75rem]:group-has-[:focus-visible]/island:opacity-0 @max-[2.75rem]:top-1 @max-[2.75rem]:right-1 @max-[2.75rem]:translate-y-0" />}
        </span>
      </Reorder.Item>
    </ActionMenuTarget>
    <ActionMenuContent>
      <IslandArrangementItems arrangement={{
        size: island.size, medium: island.medium, first: index === 0, last: index === count - 1,
        move: direction => actions.move(id, index + direction),
        resize: size => actions.resize(id, size),
      }} />
      {(opener || (locateObject && island.objectId)) && <ActionMenuSeparator />}
      {opener && <ActionMenuItem onSelect={() => actions.focus(opener.id)}>
        <CornerUpLeft />{i18n.text(islandsMessages.goToOpener)}
        <span className="ml-auto max-w-32 truncate pl-3 text-xs text-muted-foreground">{i18n.text(opener.spec.label)}</span>
      </ActionMenuItem>}
      {locateObject && island.objectId && <ActionMenuItem onSelect={() => locateObject(island.objectId!)}><LocateFixed />{i18n.text(islandsMessages.locateCard)}</ActionMenuItem>}
      <ActionMenuSeparator />
      <ActionMenuItem onSelect={() => actions.close(id)} onFocus={previewClose} onBlur={clearPreview}><X />{closeLabel}</ActionMenuItem>
      <ActionMenuItem disabled={others.length === 0} onSelect={() => actions.closeMany(others)}
        onFocus={() => onPreview(closureOf(islands, others))} onBlur={clearPreview}>{i18n.text(islandsMessages.closeOthers)}</ActionMenuItem>
      <ActionMenuItem disabled={right.length === 0} onSelect={() => actions.closeMany(right)}
        onFocus={() => onPreview(closureOf(islands, right))} onBlur={clearPreview}>{i18n.text(islandsMessages.closeRight)}</ActionMenuItem>
    </ActionMenuContent>
  </ActionMenu>;
}

/** Searchable list of every open island, offered while some are scrolled out of the titlebar. */
function IslandOverflowMenu({ hidden, islands, focusedId, disabled, onFocusIsland }: {
  hidden: number; islands: readonly ResolvedIsland[]; focusedId: string | null; disabled: boolean; onFocusIsland(id: string): void;
}) {
  const i18n = useI18n();
  const [open, setOpen] = useState(false);
  const label = i18n.formatMessage(islandsMessages.all);
  return <Popover open={open} onOpenChange={setOpen}>
    <TooltipHint content={label}>
      <PopoverTrigger asChild>
        <button type="button" disabled={disabled} aria-label={label}
          className="flex h-6.5 shrink-0 items-center gap-0.5 rounded-md pr-1 pl-1.5 text-xs font-medium text-muted-foreground tabular-nums outline-none transition-colors duration-(--motion-fast) ease-(--ease-out) hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:opacity-50 aria-expanded:bg-accent aria-expanded:text-accent-foreground dark:hover:bg-accent/50 dark:aria-expanded:bg-accent/50">
          +{i18n.formatNumber(hidden)}<ChevronDown className="size-3" aria-hidden="true" />
        </button>
      </PopoverTrigger>
    </TooltipHint>
    <PopoverContent motionPreset="command" align="end" className="w-72 p-0">
      <Command filter={filterCommandLabels}>
        <CommandInput placeholder={i18n.text(islandsMessages.search)} />
        <CommandList>
          <CommandEmpty>{i18n.text(commonMessages.noMatches)}</CommandEmpty>
          <CommandGroup>
            {islands.map(island => <CommandItem key={island.id} value={island.id} keywords={[island.displayLabel, island.description ?? ""]}
              onSelect={() => { onFocusIsland(island.id); setOpen(false); }}>
              <span className="inline-flex size-4 shrink-0 items-center justify-center text-muted-foreground [&_svg]:size-3.5" aria-hidden="true">
                {island.icon ?? <AppWindow />}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate">{island.displayLabel}</span>
                {island.description && island.description !== island.displayLabel
                  && <span className="type-caption truncate">{island.description}</span>}
              </span>
              {island.dirty && <span className="size-1.5 shrink-0 rounded-full bg-current"><span className="sr-only">{i18n.text(islandsMessages.unsaved)}</span></span>}
              <Check className={cn("shrink-0", island.id === focusedId ? "opacity-100" : "opacity-0")} aria-hidden="true" />
            </CommandItem>)}
          </CommandGroup>
        </CommandList>
      </Command>
    </PopoverContent>
  </Popover>;
}
