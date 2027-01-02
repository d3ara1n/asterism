import type { UiText } from "@asterism-app/sdk/contracts";
import { errorDisplay } from "../../../shared/error-display.ts";
import { applyLive } from "@asterism-app/runtime/shared/live-patch.ts";
import type { SessionBridge, SessionMutation, SessionResult, SessionData, SessionProgress, SessionChanged, LiveBlock } from "@asterism-app/runtime/shared/session.ts";
import type { ObjectView, WorkbenchSnapshot } from "@asterism-app/runtime/shared/workbench.ts";
import type { RendererSessionSnapshot } from "@asterism-app/sdk/renderer";
import { SessionRecordStore } from "./records";

export type SessionView = Omit<SessionData, "progress">;
type SessionOperation = Exclude<SessionMutation, { type: "start" }>;
export type WorkbenchOperation = Exclude<SessionOperation, { type: "select" }>;
export type SessionViewState = {
  data: SessionView | null; status: "loading" | "ready" | "error"; readError: UiText | null; missing: boolean;
  navigating: boolean;
};
/** Low-frequency running state: resource busy state and timeline creation in progress; retain identity when content is unchanged. */
export type SessionActivity = Omit<SessionProgress, "live">;
const emptyActivity: SessionActivity = { busyObjectIds: [], timelineBusy: false };
const emptyLive: readonly LiveBlock[] = [];

/** Group live blocks by object; reuse the previous array for objects whose block identities are all unchanged, so UIs subscribing only to their object do not rerender on other objects' deltas. */
export function groupLive(previous: ReadonlyMap<string, readonly LiveBlock[]>, blocks: readonly LiveBlock[]): Map<string, readonly LiveBlock[]> {
  const grouped = new Map<string, LiveBlock[]>();
  for (const block of blocks) {
    let list = grouped.get(block.objectId);
    if (!list) grouped.set(block.objectId, list = []);
    list.push(block);
  }
  const result = new Map<string, readonly LiveBlock[]>();
  for (const [objectId, list] of grouped) {
    const old = previous.get(objectId);
    result.set(objectId, old && old.length === list.length && old.every((block, index) => block === list[index]) ? old : list);
  }
  return result;
}
function sameActivity(a: SessionActivity, b: SessionActivity): boolean {
  return a.timelineBusy === b.timelineBusy && a.busyObjectIds.length === b.busyObjectIds.length
    && a.busyObjectIds.every(id => b.busyObjectIds.includes(id));
}

function sameView(a: ObjectView, b: ObjectView): boolean {
  return a.objectId === b.objectId && a.hidden === b.hidden && a.collapsed === b.collapsed
    && a.position.x === b.position.x && a.position.y === b.position.y
    && a.size?.width === b.size?.width && a.size?.height === b.size?.height;
}

/** Layout notifications include every card, even when only the viewport or island strip moved. */
function updateWorkbench(current: WorkbenchSnapshot, event: Extract<SessionChanged, { kind: "session.changed" }>): WorkbenchSnapshot {
  if (event.workbench) return event.workbench;
  if (!event.layout && !event.objects.length && event.title === current.title) return current;
  let objects = current.objects;
  if (event.objects.length) {
    const changed = new Map(event.objects.map(object => [object.id, object]));
    objects = objects.map(object => changed.get(object.id) ?? object);
  }
  const next = { ...current, ...event.layout, title: event.title, objects };
  if (event.layout && next.views.length === current.views.length && next.views.every((view, i) => sameView(view, current.views[i]!))) {
    next.views = current.views;
  }
  return next;
}

/** Obtain current data on opening, then apply backend changes in order; return directly when actions complete. */
export class SessionController {
  private readonly records: SessionRecordStore;
  private state: SessionViewState = { data: null, status: "loading", navigating: false, readError: null, missing: false };
  private activity: SessionActivity = emptyActivity;
  /** Wire-format streaming blocks: the baseline for applying deltas; grouped for display without conversion. */
  private wire: LiveBlock[] = [];
  private live = new Map<string, readonly LiveBlock[]>();
  private listeners = new Set<() => void>();
  private progressListeners = new Set<() => void>();
  private connections = 0;
  private pending = 0;
  private scope: AbortController | null = null;
  constructor(private readonly bridge: SessionBridge, readonly sessionId: string,
    private readonly mode: "open" | "watch", private readonly onRelease?: () => void) {
    this.records = new SessionRecordStore(bridge, sessionId);
  }
  recordSnapshot = (): RendererSessionSnapshot | null => {
    const data = this.state.data;
    return data ? this.records.snapshot(data) : null;
  };
  getSnapshot = (): SessionViewState => this.state;
  getActivity = (): SessionActivity => this.activity;
  /** The object's own live blocks; deltas for other objects do not change the returned value's identity. */
  liveOf = (objectId: string): readonly LiveBlock[] => this.live.get(objectId) ?? emptyLive;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  subscribeProgress = (listener: () => void) => { this.progressListeners.add(listener); return () => { this.progressListeners.delete(listener); }; };
  private update(patch: Partial<SessionViewState>): void {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach(listener => listener());
  }
  private setActivity({ busyObjectIds, timelineBusy }: SessionActivity): void {
    const next = { busyObjectIds, timelineBusy };
    if (!sameActivity(this.activity, next)) this.activity = next;
  }
  private receive(event: SessionChanged): void {
    if (event.kind === "session.snapshot") {
      const { progress, ...data } = event.data;
      this.wire = progress.live;
      this.live = groupLive(new Map(), this.wire);
      this.setActivity(progress);
      this.update({ data, status: "ready", readError: null, missing: false });
      this.progressListeners.forEach(listener => listener());
    } else if (event.kind === "session.progress") {
      if (event.live) {
        this.wire = applyLive(this.wire, event.live);
        this.live = groupLive(this.live, this.wire);
      }
      this.setActivity(event);
      this.progressListeners.forEach(listener => listener());
    } else if (event.kind === "session.changed") {
      const current = this.state.data;
      if (!current) return;
      const workbench = updateWorkbench(current.workbench, event);
      const { nodes, pending } = this.records.apply(current, event.nodes, event.completed);
      this.update({ data: { ...current, title: event.title, cursor: event.cursor, workbench, nodes, pending } });
    }
  }
  connect(): () => void {
    if (this.connections++ === 0) {
      const scope = this.scope = new AbortController();
      // A page joining a running session must receive a baseline before applying live deltas.
      let initialized = false;
      const unsubscribe = this.bridge.onChanged(event => {
        if (scope.signal.aborted || event.sessionId !== this.sessionId) return;
        // Sleep or archival releases watches even if the page stays mounted across reactivation.
        if (initialized && event.kind === "session.lifecycle" && event.reactivated) {
          initialized = false;
          void this.refresh();
          return;
        }
        if (event.kind === "session.snapshot") initialized = true;
        if (initialized) this.receive(event);
      });
      scope.signal.addEventListener("abort", unsubscribe, { once: true });
      void this.refresh();
    }
    let open = true;
    return () => {
      if (!open) return;
      open = false;
      if (--this.connections > 0) return;
      this.scope?.abort(); this.scope = null;
      void this.bridge.execute({ type: "unwatch", sessionId: this.sessionId });
      this.releaseWhenIdle();
    };
  }
  private releaseWhenIdle(): void {
    if (this.connections || this.pending) return;
    queueMicrotask(() => { if (!this.connections && !this.pending) this.onRelease?.(); });
  }
  /** The page's observation mode also applies on explicit retries. Snapshots and deltas share one ordered channel. */
  refresh = async (): Promise<void> => {
    const scope = this.scope;
    if (!scope) return;
    try {
      const result = await this.bridge.execute({ type: this.mode, sessionId: this.sessionId });
      if (!scope.signal.aborted && !result.ok)
        this.update({ status: "error", readError: errorDisplay(result.error), missing: result.error.code === "not_found" });
    } catch {
      if (!scope.signal.aborted) this.update({ status: "error", readError: "The session connection was lost. Reopen the session to retry." });
    }
  };
  execute = async (command: SessionOperation): Promise<SessionResult> => {
    if (command.sessionId !== this.sessionId || !this.connections || this.state.status !== "ready")
      return { ok: false, error: { code: "unavailable", message: "Open the current session before making changes." } };
    const navigating = command.type === "select";
    if (navigating) this.update({ navigating: true });
    this.pending++;
    try { return await this.bridge.execute(command); }
    catch { return { ok: false, error: { code: "unavailable", message: "The session connection was lost." } }; }
    finally {
      if (navigating) this.update({ navigating: false });
      this.pending--; this.releaseWhenIdle();
    }
  };
  cancelCreation = async (requestId: string): Promise<void> => {
    await this.bridge.execute({ type: "resource.create.cancel", sessionId: this.sessionId, requestId });
  };
  branchFrom = (nodeId: string | null): Promise<SessionResult> => this.execute({ type: "select", sessionId: this.sessionId, nodeId });
}
