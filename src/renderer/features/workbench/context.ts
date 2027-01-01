import type { WorkbenchOperation } from "../session/controller";
import { createContext, createElement, useContext, useRef, useSyncExternalStore, type ReactNode } from "react";
import type { WorkbenchSnapshot } from "@asterism-app/runtime/shared/workbench";
import type { SessionController } from "../session/controller";
import type { WorkbenchCanvas } from "./canvas";

/** Environment provided by the workbench to cards and islands; card node data retains only objects and view state. */
export interface WorkbenchEnvironment {
  controller: SessionController;
  session: WorkbenchSnapshot;
  ready: boolean;
  run: (command: WorkbenchOperation) => Promise<boolean>;

}
/** Object islands of the current session: one per object, opened from its card and closed back to it. */
export interface WorkbenchIslands {
  readonly canvasVisible: boolean;
  /** Object IDs currently open in object islands for this session. */
  readonly openObjects: ReadonlySet<string>;
  /** Object ID of the currently focused object island, or null when focus is elsewhere (such as the canvas or a detail panel). */
  readonly focusedObjectId: string | null;
  openObject(objectId: string, origin: HTMLElement | null, options?: { hideCanvas?: boolean; focus?: boolean }): void;
  closeObject(objectId: string): void;
  setCanvasVisible(visible: boolean): void;
}
export type WorkbenchView = WorkbenchEnvironment & {
  canvas: WorkbenchCanvas;
  islands: WorkbenchIslands;
};

/** Canvas cards observe their own node and island, not the graph or the strip's selection. */
type CardActions = Pick<WorkbenchView, "ready" | "run" | "canvas">
  & Pick<WorkbenchIslands, "openObject" | "closeObject"> & { sessionId: string; active: boolean };
const CardActionsContext = createContext<CardActions | null>(null);
export const CardActionsProvider = CardActionsContext.Provider;
export function useCardActions(): CardActions {
  const actions = useContext(CardActionsContext);
  if (!actions) throw new Error("Card actions require a canvas.");
  return actions;
}

/** Locate an object without changing the user's choice of canvas or object islands. */
export async function locateWorkbenchObject({ islands, canvas }: WorkbenchView, id: string, options?: { focus?: boolean; expand?: boolean }) {
  if (options?.focus === false) islands.openObject(id, null, { focus: false });
  else if (islands.openObjects.has(id) || !islands.canvasVisible) islands.openObject(id, null);
  else await canvas.locateObjects([id], { select: true, expand: options?.expand });
}

/**
 * Object islands and the docked panel live outside the workbench's React subtree;
 * the application holds a store, the current workbench writes its latest environment into it, and consumers subscribe through WorkbenchScope.
 */
export class WorkbenchStore {
  private value: WorkbenchView | null = null;
  private listeners = new Set<() => void>();
  get = (): WorkbenchView | null => this.value;
  set(value: WorkbenchView): void { this.value = value; this.listeners.forEach(listener => listener()); }
  /** Withdraw the environment only if it is still current; no effect after another workbench has replaced it. */
  clear(value: WorkbenchView): void {
    if (this.value !== value) return;
    this.value = null; this.listeners.forEach(listener => listener());
  }
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
}

/** The application's outlet, read at handling time by services that act on whichever workbench is current, such as resource location. */
export const WorkbenchStoreContext = createContext<WorkbenchStore | null>(null);

export const WorkbenchContext = createContext<WorkbenchView | null>(null);

/**
 * Outlying views are bound to their session: accept only that session's environment and retain the last one after switching sessions,
 * allowing exiting content to keep its original environment; render nothing until that environment is ready.
 */
export function WorkbenchScope({ store, sessionId, children }: { store: WorkbenchStore; sessionId: string; children: ReactNode }) {
  const current = useSyncExternalStore(store.subscribe, store.get);
  const pinned = useRef<WorkbenchView | null>(null);
  if (current?.session.id === sessionId) pinned.current = current;
  const value = pinned.current;
  return value ? createElement(WorkbenchContext.Provider, { value }, children) : null;
}

export function useWorkbench(): WorkbenchView {
  const value = useContext(WorkbenchContext);
  if (!value) throw new Error("useWorkbench must be used inside a Workbench.");
  return value;
}
