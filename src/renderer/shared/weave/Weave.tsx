import { clientUuid } from "@asterism-app/runtime/shared/client-uuid.ts";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";

import { createContext, useCallback, useContext, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type Ref } from "react";
import type { UiText } from "@asterism-app/sdk/contracts";
import { useI18n, type RendererIslandNavigation, type RendererIslandOpenOptions } from "@asterism-app/sdk/renderer";
import { windowGeometry } from "@asterism-app/runtime/shared/desktop";
import type { IslandView } from "@asterism-app/runtime/shared/workbench";
import { cn } from "@asterism-app/ui/utils";
import { Tooltip, TooltipContent, TooltipTrigger } from "@asterism-app/ui/ui/tooltip";

import { fadeTransition, islandTransition } from "./motion";
import { islandsMessages } from "../../messages/islands";
import { toast } from "../toast";
import { bindIsland, closure, closureOf, focusAfterClose, follow, islandTarget, layout, openIsland, removeIslands, reorderIsland, type IslandSlot, type IslandWidth, type Span } from "./model";

interface ViewportGeometry { width: number; origin: number; dpr: number }

/** Settled layout changes place islands immediately; opacity and scale keep their usual timing. */
const settledTransition = { ...islandTransition, x: { duration: 0 }, width: { duration: 0 } };

/** Island declaration: width, accessible name, and content. origin is the element that opened it, used for expansion animation and focus restoration. */
export interface IslandSpec {
  /** Initial content lookup key within the weave; opening an existing key locates that island. */
  key: string;
  width: IslandWidth;
  label: UiText;
  /** Optional secondary detail shown in navigation tooltips and used to disambiguate identical labels. */
  description?: UiText;
  /** Optional icon shown in island navigation. */
  icon?: ReactNode;
  render: (navigation?: RendererIslandNavigation) => ReactNode;
  /** False omits the shell; transparent retains its border, clipping, and focus highlight without a background fill. Defaults to a card surface. */
  surface?: boolean | "transparent";
  origin?: HTMLElement | null;
  /** Ordinary islands only: serializable content from which the owner can rebuild this island; absent for islands that exist only while open. */
  restore?: IslandView;
  /** A temporary view opened by an object lives with that object, independently of its mounted card. */
  ownerObjectId?: string;
}

/** Presentation and renderer remain unchanged when the containing instance binds a different lookup key. */
type IslandContent = Omit<IslandSpec, "key">;

/** Live navigation metadata an island can update after mounting. */
export interface IslandMetaPatch {
  label?: UiText;
  description?: UiText;
  icon?: ReactNode;
  dirty?: boolean;
}

/** Ordinary island state: owner is the island that opened it; size is a fixed width chosen through the island menu, or null for the declared width. */
export interface StripIsland {
  id: string; key: string; owner: string | null; size: number | null; spec: IslandContent;
  /** Live unsaved state reported by the island's panel shell for navigation indicators. */
  dirty?: boolean;
  /** Live activation only; restoration uses spec.restore, not this request. */
  navigation?: RendererIslandNavigation;
}
/**
 * Ownership of the strip by one mounted context (such as a session workbench): id identifies the context,
 * while owner distinguishes overlapping mounts of the same context during transitions.
 */
export interface StripScope { readonly id: string; readonly owner: symbol }
/**
 * focus null means the root. scope names the context and mount that currently own the strip;
 * an owner persists the arrangement only while it holds scope, so clearing islands for navigation or overlapping exit transitions is not recorded.
 * settle marks the latest change as a replacement of the root's content: remaining islands take their new place at once instead of moving.
 * reveal increments on explicit navigation/open requests so the viewport scrolls back to an already-focused island if manually scrolled away.
 */
export interface StripState { islands: readonly StripIsland[]; focus: string | null; scope: StripScope | null; settle: boolean; rootVisible: boolean; reveal: number }
/** settle: remaining islands jump to their new layout, for closes that accompany replacing the root's content. */
export interface CloseOptions { settle?: boolean }

interface WeaveHandlers {
  close: (id: string, force: boolean) => Promise<boolean>;
  closeMany: (ids: readonly string[]) => Promise<boolean>;
  focus: (id: string) => void;
}

/** Ordinary island strip of one weave: an external store so cards and persistence can observe open identities without rerendering the weave's owner. */
export class IslandStrip {
  private state: StripState = { islands: [], focus: null, scope: null, settle: false, rootVisible: true, reveal: 0 };
  private weave: WeaveHandlers | null = null;
  private readonly listeners = new Set<() => void>();
  readonly subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  readonly getSnapshot = () => this.state;
  findByKey(key: string): StripIsland | undefined { return this.state.islands.find(island => island.key === key); }
  has(key: string): boolean { return this.findByKey(key) !== undefined; }
  /** Every change animates unless it says otherwise. */
  set(next: Partial<StripState>) {
    this.state = { ...this.state, settle: false, ...next };
    for (const listener of this.listeners) listener();
  }
  /** Focus an island (or the root) and reveal it in the viewport; no-op when no weave shows this strip. */
  focus(id: string): void {
    this.weave?.focus(id);
  }
  /** Close an island and the islands it opened through the mounted weave; false when no weave shows this strip. */
  close(id: string, options?: { force?: boolean }): Promise<boolean> {
    return this.weave ? this.weave.close(id, options?.force ?? false) : Promise.resolve(false);
  }
  /** Close several islands and the islands they opened, consulting their guards once; any refusal keeps them all. False when declined or no weave shows this strip. */
  closeMany(ids: readonly string[]): Promise<boolean> {
    return this.weave ? this.weave.closeMany(ids) : Promise.resolve(false);
  }
  /** Move an ordinary island to an index of the order and make it the focus; the viewport follows. */
  move(id: string, index: number): void {
    const islands = reorderIsland(this.state.islands, id, index);
    if (islands !== this.state.islands || this.state.focus !== id) this.set({ islands, focus: id });
  }
  /** Fix an ordinary island's width, or restore its declared width with null. */
  resize(id: string, size: number | null): void {
    this.set({ islands: this.state.islands.map(island => island.id === id ? { ...island, size } : island) });
  }
  /** Locate content and close that instance; an absent key has nothing to close. */
  closeByKey(key: string, options?: { force?: boolean }): Promise<boolean> {
    const island = this.findByKey(key);
    return island ? this.close(island.id, options) : Promise.resolve(true);
  }
  /** Called by the weave showing this strip. */
  attach(handlers: WeaveHandlers): () => void {
    this.weave = handlers;
    return () => { if (this.weave === handlers) this.weave = null; };
  }
}

/** Explicit cancellation action of an island; independent of its ability to close. */
export type IslandCancel = () => void | Promise<void>;

/** Close guard: returning false (or resolving to false) cancels closing; can asynchronously await user confirmation. */
export type CloseGuard = () => boolean | Promise<boolean>;

/** Window controls of an ordinary island, presented by the island chrome. */
export interface IslandArrangement {
  size: number | null;
  /** Medium preset width that size presets scale. */
  medium: number;
  first: boolean;
  last: boolean;
  move(direction: -1 | 1): void;
  resize(size: number | null): void;
}

export interface IslandApi {
  /** Stable instance identity, independent of its content lookup key. */
  readonly id: string;
  /** Current ordinary content key; null for the host-managed root. */
  readonly key: string | null;
  /** Whether an ordinary island with this content key is open in the weave. */
  has: (key: string) => boolean;
  /** Rebind this instance in place. An occupied key is reported and leaves the binding unchanged; absent instances return false. */
  bindKey: (key: string) => boolean;
  /** Open at the right end or locate by content key. Returns the shown instance and whether it was created, or null when the owner is absent. */
  open: (spec: IslandSpec, options?: RendererIslandOpenOptions) => Promise<{ id: string; opened: boolean } | null>;
  /** Close this island and the islands it opened, transitively (no effect on the root). force skips guards for invalid content. Resolves to whether it closed. */
  close: (options?: { force?: boolean }) => Promise<boolean>;
  /** Close the islands this island opened, transitively; with target, only that directly owned island and the islands it opened. */
  closeOwned: (options?: { force?: boolean; target?: string }) => Promise<boolean>;
  /** Register a close guard for this island and return an unregister function. Usually used through useCloseGuard. */
  guard: (guard: CloseGuard) => () => void;
  /** Register the island's cancellation action and return an unregister function. One owner declares this action. */
  onCancel: (action: IslandCancel) => () => void;
  /** Update live navigation metadata (label, description, icon, or dirty state) for this ordinary island. */
  setMeta: (patch: IslandMetaPatch) => void;
  /** Present on ordinary islands only. */
  arrangement?: IslandArrangement;
}
const IslandContext = createContext<IslandApi | null>(null);
const StripContext = createContext<IslandStrip | null>(null);
export interface WeaveHandle {
  /** Close every ordinary island. When replacing root content, optionally check its guards last without removing the root. */
  closeAll(options?: CloseOptions & { guardRoot?: boolean }): Promise<boolean>;
  /** Close an island of this weave as if through its own controls. */
  close(id: string, options?: CloseOptions): Promise<boolean>;
  /** Focus an island (or the root, expanding it if collapsed) and reveal it in the viewport. */
  focus(id: string): void;
}
/** Use within island content. */
export function useIsland(): IslandApi {
  const api = useContext(IslandContext);
  if (!api) throw new Error("useIsland must be used inside a Weave island.");
  return api;
}
/** The ordinary island strip of the containing weave, for owners that restore and persist its arrangement. */
export function useIslandStrip(): IslandStrip {
  const strip = useContext(StripContext);
  if (!strip) throw new Error("useIslandStrip must be used inside a Weave.");
  return strip;
}
/** Subscribe to whether an ordinary island is open in the containing weave; usable in memoized content that does not rerender with the weave. */
export function useIslandOpen(key: string): boolean {
  const strip = useContext(StripContext);
  if (!strip) throw new Error("useIslandOpen must be used inside a Weave.");
  return useSyncExternalStore(strip.subscribe, () => strip.has(key));
}

/** Bind a settings editor to its current saved identity; new entries keep their creation key until saving succeeds. */
export function useIslandKey(key: string) {
  const island = useIsland();
  useLayoutEffect(() => { island.bindKey(key); }, [island, key]);
}

/**
 * Register a close guard for the containing island: consulted when closing this island or an island that owns it.
 * A null guard allows closing; guards always use the latest callback, with no need to reregister on state changes.
 */
export function useCloseGuard(guard: CloseGuard | null) {
  const island = useIsland();
  const latest = useRef(guard);
  latest.current = guard;
  useEffect(() => island.guard(() => latest.current ? latest.current() : true), [island]);
}

/** Declare the containing island's cancellation action; null leaves it without an island-level Escape action. */
export function useIslandCancel(action: IslandCancel | null) {
  const island = useIsland();
  const latest = useRef(action);
  latest.current = action;
  const enabled = action !== null;
  useEffect(() => enabled ? island.onCancel(() => latest.current?.()) : undefined, [island, enabled]);
}

/** Effective width: a chosen size holds regardless of the window and may overflow into strip scrolling. */
function islandWidth(island: StripIsland): IslandWidth {
  return island.size === null ? island.spec.width : { min: island.size, max: island.size };
}
/** Medium preset width of an island's declared width; size presets scale it. */
export function mediumWidth(width: IslandWidth): number {
  return width.max ?? Math.round(width.min * 1.5);
}

/**
 * One Island viewport: the root followed by ordinary islands, left to right.
 * Ordinary islands open at the right end, swap through the island menu, and close with the islands they opened.
 * When all min widths fit, distribute by grow and center without translation; otherwise fall back to min and let the viewport follow focus.
 */
export function Weave({ label, root, strip: external, className, collapsibleRoot = false, ref }: {
  label: string; root: IslandSpec; className?: string;
  /** Owner-provided strip for persistence and outside observation; otherwise the weave keeps its own. */
  strip?: IslandStrip;
  /** When true, the root (canvas) can be hidden while ordinary islands are open, or shown side by side with them. */
  collapsibleRoot?: boolean;
  ref?: Ref<WeaveHandle>;
}) {
  const i18n = useI18n();
  const viewport = useRef<HTMLDivElement>(null);
  const [internal] = useState(() => new IslandStrip());
  const strip = external ?? internal;
  const state = useSyncExternalStore(strip.subscribe, strip.getSnapshot);
  const [geometry, setGeometry] = useState<ViewportGeometry>({ width: 0, origin: 0, dpr: window.devicePixelRatio });
  const { width, origin, dpr } = geometry;
  const [scroll, setScroll] = useState<{ spans: readonly Span[] | null; focus: string; reveal: number; offset: number }>({ spans: null, focus: "", reveal: 0, offset: 0 });
  const allIslands = useMemo<{ id: string; spec: IslandContent; width: IslandWidth; island?: StripIsland }[]>(() => [{ id: root.key, spec: root, width: root.width },
    ...state.islands.map(island => ({ id: island.id, spec: island.spec, width: islandWidth(island), island }))],
  [root, state.islands]);
  const showRoot = !collapsibleRoot || state.rootVisible || state.islands.length === 0;
  const visibleIslands = useMemo(() => showRoot ? allIslands : allIslands.slice(1), [showRoot, allIslands]);
  const visibleIds = useMemo(() => new Set(visibleIslands.map(item => item.id)), [visibleIslands]);
  const focus = state.focus !== null && visibleIds.has(state.focus) ? state.focus : (visibleIslands[0]?.id ?? root.key);
  const gap = windowGeometry.gap;

  useLayoutEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const measure = () => {
      // Both pages position the viewport relative to the page's left edge, independent of Space's animated translation.
      const width = element.clientWidth, origin = element.offsetLeft, dpr = window.devicePixelRatio;
      setGeometry(current => current.width === width && current.origin === origin && current.dpr === dpr
        ? current : { width, origin, dpr });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    // Moving between displays can change the pixel grid without changing the CSS viewport size.
    const resolution = window.matchMedia(`(resolution: ${dpr}dppx)`);
    resolution.addEventListener("change", measure);
    return () => {
      resolution.removeEventListener("change", measure);
      observer.disconnect();
    };
  }, [dpr]);

  // Content-key changes do not change geometry or make the viewport follow focus again after manual scrolling.
  const slots = JSON.stringify(visibleIslands.map(item => ({ id: item.id, width: item.width })));
  const { spans, total, overflow } = useMemo(() => layout(JSON.parse(slots) as IslandSlot[], width, gap), [slots, width, gap]);
  const spanById = useMemo(() => new Map(visibleIslands.map((item, index) => [item.id, spans[index] ?? { left: 0, width: 0 }])), [visibleIslands, spans]);
  const focusIndex = Math.max(0, visibleIslands.findIndex(item => item.id === focus));
  // Apply new layout constraints before rendering Islands, so viewport resizing and focus following share one geometry update.
  // Manual strip scrolling keeps its offset until the layout, focused island, or explicit reveal request changes.
  const followChanged = scroll.spans !== spans || scroll.focus !== focus || scroll.reveal !== state.reveal;
  const offset = followChanged ? (overflow ? follow(spans, focusIndex, width, scroll.offset) : 0) : scroll.offset;
  if (followChanged) setScroll({ spans, focus, reveal: state.reveal, offset });

  // Guards may asynchronously await confirmation while state changes: always decide using the latest state rather than the closure captured at initiation.
  const latest = useRef({ root, order: allIslands.map(item => item.id), collapsibleRoot, showRoot });
  latest.current = { root, order: allIslands.map(item => item.id), collapsibleRoot, showRoot };
  const guards = useRef(new Map<string, Set<CloseGuard>>());
  const pending = useRef(false);
  const cancellations = useRef(new Map<string, { action: IslandCancel; pending: boolean }>());
  /** Consult guards in order (deepest first); any refusal cancels the operation. Ignore other close requests while consulting. */
  const release = async (ids: readonly string[], force?: boolean): Promise<boolean> => {
    if (force || ids.length === 0) return true;
    if (pending.current) return false;
    pending.current = true;
    try {
      for (const id of ids) for (const guard of guards.current.get(id) ?? []) if (!(await guard())) return false;
      return true;
    } finally { pending.current = false; }
  };
  const focusElement = (id: string) => requestAnimationFrame(() => {
    const element = viewport.current?.querySelector<HTMLElement>(`[data-island="${CSS.escape(id)}"]`);
    // The destination may already have focused a control while handling navigation.
    if (element && !element.contains(element.ownerDocument.activeElement)) element.focus({ preventScroll: true });
  });
  const known = (id: string) => latest.current.order.includes(id);
  /** Remove ordinary islands and settle focus on the visible composed order before removal. */
  const remove = (removed: readonly string[], settle = false) => {
    const current = strip.getSnapshot();
    const nextIslands = removeIslands(current.islands, removed);
    const nextRootVisible = nextIslands.length === 0 ? true : current.rootVisible;
    const ordinaryOrder = current.islands.map(island => island.id);
    const rootKey = latest.current.root.key;
    const order = !latest.current.collapsibleRoot || nextRootVisible ? [rootKey, ...ordinaryOrder] : ordinaryOrder;
    const focused = current.focus !== null && order.includes(current.focus) ? current.focus : (order[0] ?? rootKey);
    strip.set({
      islands: nextIslands,
      focus: focusAfterClose(order, removed, focused, rootKey),
      rootVisible: nextRootVisible,
      settle,
    });
  };
  const open = async (owner: string, spec: IslandSpec, options?: RendererIslandOpenOptions) => {
    if (!known(owner)) return null;
    const current = strip.getSnapshot();
    const { key, ...content } = spec;
    const shouldFocus = options?.focus !== false;
    const next = openIsland(current.islands, { id: clientUuid(), key, owner, size: null, spec: content });
    const target = options?.navigation;
    const islands = target === undefined ? next.islands : next.islands.map(island => island === next.island
      ? { ...island, navigation: { target } } : island);
    if (shouldFocus) {
      strip.set({ islands, focus: next.island.id, reveal: current.reveal + 1 });
      // A located island receives focus here; a new one focuses itself after mounting.
      if (!next.opened) focusElement(next.island.id);
    } else {
      strip.set({ islands });
    }
    return { id: next.island.id, opened: next.opened };
  };
  const setMeta = (id: string, patch: IslandMetaPatch) => {
    const current = strip.getSnapshot();
    const index = current.islands.findIndex(island => island.id === id);
    if (index < 0) return;
    const island = current.islands[index]!;
    const nextLabel = patch.label !== undefined ? patch.label : island.spec.label;
    const nextDescription = patch.description !== undefined ? patch.description : island.spec.description;
    const nextIcon = patch.icon !== undefined ? patch.icon : island.spec.icon;
    const nextDirty = patch.dirty !== undefined ? patch.dirty : island.dirty;
    if (Object.is(nextLabel, island.spec.label) && Object.is(nextDescription, island.spec.description)
      && Object.is(nextIcon, island.spec.icon) && Object.is(nextDirty, island.dirty)) return;
    const islands = current.islands.slice();
    islands[index] = {
      ...island,
      dirty: nextDirty,
      spec: { ...island.spec, label: nextLabel, description: nextDescription, icon: nextIcon },
    };
    strip.set({ islands });
  };
  const bindKey = (id: string, key: string) => {
    const current = strip.getSnapshot();
    const result = bindIsland(current.islands, id, key);
    if (!result.ok) {
      if (result.reason === "occupied") toast.error(i18n.text(islandsMessages.alreadyOpen));
      return false;
    }
    if (result.islands !== current.islands) strip.set({ islands: result.islands });
    return true;
  };
  // AnimatePresence completes the exit animation before unmounting.
  const close = async (id: string, force?: boolean, settle?: boolean) => {
    if (id === latest.current.root.key) return false;
    const ordinary = strip.getSnapshot().islands.find(island => island.id === id);
    if (!ordinary) return false;
    if (!(await release(closure(strip.getSnapshot().islands, id), force))) return false;
    const removed = closure(strip.getSnapshot().islands, id);
    if (!removed.includes(id)) return true;
    remove(removed, settle);
    const origin = ordinary.spec.origin;
    if (origin?.isConnected) requestAnimationFrame(() => origin.focus({ preventScroll: true }));
    return true;
  };
  const closeOwned = async (id: string, force?: boolean, target?: string) => {
    const owned = () => {
      const islands = strip.getSnapshot().islands;
      if (target === undefined) return closure(islands, id).filter(item => item !== id);
      return islands.some(island => island.id === target && island.owner === id) ? closure(islands, target) : [];
    };
    if (!(await release(owned(), force))) return false;
    remove(owned());
    return true;
  };
  const closeMany = async (ids: readonly string[]) => {
    const affected = () => closureOf(strip.getSnapshot().islands, ids);
    if (!(await release(affected()))) return false;
    const removed = affected();
    if (removed.length) remove(removed);
    return true;
  };
  const closeAll: WeaveHandle["closeAll"] = async options => {
    const ids = closure(strip.getSnapshot().islands);
    if (options?.guardRoot) ids.push(latest.current.root.key);
    if (!(await release(ids))) return false;
    remove(strip.getSnapshot().islands.map(island => island.id), options?.settle);
    return true;
  };
  const guard = (id: string, fn: CloseGuard) => {
    const set = guards.current.get(id) ?? new Set();
    set.add(fn); guards.current.set(id, set);
    return () => { set.delete(fn); if (!set.size) guards.current.delete(id); };
  };
  const onCancel = (id: string, action: IslandCancel) => {
    if (cancellations.current.has(id)) throw new Error(`Island ${id} already has a cancellation action.`);
    const entry = { action, pending: false };
    cancellations.current.set(id, entry);
    return () => { cancellations.current.delete(id); };
  };
  const setFocus = (id: string) => {
    if (!latest.current.showRoot && id === latest.current.root.key) return;
    if (strip.getSnapshot().focus !== id) strip.set({ focus: id });
  };
  /** Explicit island navigation: focus the target (expanding the root if hidden), reveal it in the viewport, and move DOM focus. */
  const moveTo = (id: string) => {
    const current = strip.getSnapshot();
    if (id === latest.current.root.key) {
      strip.set({ rootVisible: true, focus: id, reveal: current.reveal + 1 });
      focusElement(id);
      return;
    }
    if (!current.islands.some(island => island.id === id)) return;
    strip.set({ focus: id, reveal: current.reveal + 1 });
    focusElement(id);
  };
  const has = (id: string) => strip.has(id);
  // An identity absent from the weave has nothing to close.
  useImperativeHandle(ref, () => ({
    closeAll,
    close: (id, options) => known(id) ? close(id, false, options?.settle) : Promise.resolve(true),
    focus: moveTo,
  }));
  const latestHandlers = useRef({ close, closeMany, focus: moveTo });
  latestHandlers.current = { close, closeMany, focus: moveTo };
  useEffect(() => strip.attach({
    close: (id, force) => latestHandlers.current.close(id, force),
    closeMany: ids => latestHandlers.current.closeMany(ids),
    focus: id => latestHandlers.current.focus(id),
  }), [strip]);

  const shift = overflow ? -offset : (width - total) / 2;
  const onWheel = (event: React.WheelEvent) => {
    if (!overflow || Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
    if ((event.target as Element).closest(".island-body")) return; // Do not take over inside islands (including the canvas)
    setScroll(current => ({ ...current, offset: Math.min(Math.max(current.offset + event.deltaX, 0), total - width) }));
  };
  const onKeyDown = async (event: React.KeyboardEvent) => {
    // Local controls handle Escape first. Portal events belong to their own surface, not the island strip.
    if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing || event.repeat
      || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
      || !event.currentTarget.contains(event.target as Node)) return;
    const cancellation = cancellations.current.get(focus);
    if (!cancellation) return;
    event.preventDefault(); event.stopPropagation();
    if (cancellation.pending) return;
    cancellation.pending = true;
    try { await cancellation.action(); }
    finally { cancellation.pending = false; }
  };
  const ordinaries = state.islands;

  return <StripContext.Provider value={strip}><div className={cn("weave-viewport", className)} aria-label={label} role="group" ref={viewport} onWheel={onWheel} onKeyDown={onKeyDown}>
    {/* Do not lay out islands until viewport width is measured, avoiding a frame of overflow layout at zero width. */}
    <div className="weave-strip" style={{ visibility: width ? undefined : "hidden" }}>
      {/* Each island is absolutely positioned and interpolates to its own target x and width: adding, removing, or swapping islands makes others smoothly move from their current positions. */}
      <AnimatePresence initial={false}>{allIslands.map(({ id, spec, island }) => {
        const parked = !visibleIds.has(id);
        const span = spanById.get(id) ?? { left: 0, width };
        const visibleLeft = span.left - (overflow ? offset : 0), visibleRight = visibleLeft + span.width;
        const hidden = parked || (overflow && (visibleRight <= 0 || visibleLeft >= width));
        const peek = !parked && overflow && !hidden && (visibleLeft < -1 || visibleRight > width + 1);
        const position = island ? ordinaries.indexOf(island) : -1;
        const target = islandTarget(span, shift, origin, dpr);
        return <Island key={id} spec={spec} navigation={island?.navigation} width={target.width} x={parked ? 0 : target.left} viewport={geometry} settle={state.settle} hidden={hidden} parked={parked} peek={peek}
          autoFocus={id === focus}
          focused={!parked && visibleIslands.length > 1 && id === focus}
          api={{
            id, key: island?.key ?? null, has, bindKey: key => bindKey(id, key),
            open: (next, options) => open(id, next, options),
            close: options => close(id, options?.force),
            closeOwned: options => closeOwned(id, options?.force, options?.target),
            guard: fn => guard(id, fn),
            onCancel: action => onCancel(id, action),
            setMeta: patch => setMeta(id, patch),
            arrangement: island && {
              size: island.size, medium: mediumWidth(island.spec.width),
              first: position === 0, last: position === ordinaries.length - 1,
              move: direction => {
                const index = strip.getSnapshot().islands.findIndex(item => item.id === id);
                if (index < 0) return;
                strip.move(id, index + direction);
                focusElement(id);
              },
              resize: size => strip.resize(id, size),
            },
          }}
          onFocus={() => setFocus(id)} />;
      })}</AnimatePresence>
    </div>
    {/* Segmented navigation during overflow: each segment corresponds to an island; clicking focuses it and the viewport follows, allowing even completely displaced islands to return into view. */}
    {overflow && <div className="weave-indicator">
      {visibleIslands.map(({ id, spec }, index) => {
        const span = spans[index] ?? { left: 0, width: 0 };
        const visibleLeft = span.left - offset, visibleRight = visibleLeft + span.width;
        const visible = visibleRight > 0 && visibleLeft < width;
        const name = i18n.text(spec.label);
        const hint = spec.description ? i18n.text(spec.description) : name;
        return <Tooltip key={id}><TooltipTrigger asChild>
          <button type="button" className="weave-segment" aria-label={name} aria-current={id === focus || undefined}
            data-visible={visible || undefined}
            style={{ left: `${(span.left / total) * 100}%`, width: `${(span.width / total) * 100}%` }}
            onClick={() => moveTo(id)} />
        </TooltipTrigger><TooltipContent>{hint}</TooltipContent></Tooltip>;
      })}
    </div>}
  </div></StripContext.Provider>;
}

function useStableIsland(api: IslandApi): IslandApi {
  const latest = useRef(api);
  latest.current = api;
  return useMemo(() => ({
    get id() { return latest.current.id; }, get key() { return latest.current.key; }, get arrangement() { return latest.current.arrangement; },
    has: key => latest.current.has(key), bindKey: key => latest.current.bindKey(key),
    open: (spec, options) => latest.current.open(spec, options), close: options => latest.current.close(options),
    closeOwned: options => latest.current.closeOwned(options), guard: fn => latest.current.guard(fn),
    onCancel: action => latest.current.onCancel(action),
    setMeta: patch => latest.current.setMeta(patch),
  }), []);
}

function Island({ ref, spec, navigation, width, x, viewport, settle, hidden, parked, peek, autoFocus, focused, api, onFocus }: {
  ref?: React.Ref<HTMLElement>; spec: IslandContent; navigation?: RendererIslandNavigation; width: number; x: number; viewport: ViewportGeometry; settle: boolean; hidden: boolean; parked: boolean; peek: boolean; autoFocus: boolean; focused: boolean; api: IslandApi; onFocus: () => void;
}) {
  const i18n = useI18n();
  const element = useRef<HTMLElement>(null);
  // Islands opened in the foreground by content receive focus after mounting; background opens preserve current focus.
  useEffect(() => { if (spec.origin && autoFocus) element.current?.focus({ preventScroll: true }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const stable = useStableIsland(api);
  const latestFocus = useRef(onFocus);
  latestFocus.current = onFocus;
  const focusSelf = useCallback(() => latestFocus.current(), []);
  const surface = spec.surface ?? true;
  const reducedMotion = useReducedMotion();
  const [geometry, setGeometry] = useState({ x, width, viewport, resized: false });
  if (!parked && (geometry.x !== x || geometry.width !== width || geometry.viewport !== viewport)) {
    // The viewport already moves continuously during Dock transitions and native resizing; do not animate behind it.
    setGeometry({ x, width, viewport, resized: geometry.viewport !== viewport });
  }
  const [settledHidden, setSettledHidden] = useState(hidden);
  useEffect(() => {
    if (!hidden) {
      setSettledHidden(false);
      return;
    }
    if (settledHidden) return;
    const timer = window.setTimeout(() => setSettledHidden(true), 450);
    return () => window.clearTimeout(timer);
  }, [hidden, settledHidden]);
  const hideContent = hidden && settledHidden;
  const targetWidth = parked && geometry.width > 0 ? geometry.width : width;
  // For islands partially outside the viewport, clicking the exposed portion brings them into view.
  // Ordinary Island changes still interpolate from their current position and width.
  return <motion.section ref={node => { element.current = node; if (typeof ref === "function") ref(node); else if (ref) ref.current = node; }}
    initial={{ opacity: 0, x: x - 16, scale: 0.98, width: targetWidth }} animate={{ opacity: parked ? 0 : 1, x, scale: parked ? 0.985 : 1, width: targetWidth }} exit={{ opacity: 0, scale: 0.98, transition: fadeTransition }}
    transition={settle || geometry.resized || reducedMotion ? settledTransition : islandTransition} data-island={api.id} tabIndex={-1} aria-label={i18n.text(spec.label)}
    onAnimationComplete={() => { if (hidden) setSettledHidden(true); }}
    inert={hidden} aria-hidden={hidden || undefined} data-peek={peek || undefined} data-focused={focused || undefined}
    data-surface={surface || undefined}
    style={parked ? { pointerEvents: "none", zIndex: 0 } : { zIndex: 1 }}
    className="island"
    onFocusCapture={focusSelf} onPointerDownCapture={focusSelf}>
    {surface && <div className="surface-backdrop" aria-hidden="true" />}
    <div className="island-body" style={hideContent ? { contentVisibility: "hidden" } : undefined}><IslandContext.Provider value={stable}>{spec.render(navigation)}</IslandContext.Provider></div>
  </motion.section>;
}
