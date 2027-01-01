import { nanoid } from "nanoid";
import { PluginApiError, type ObjectExecutor, type SessionExecutor, type ToolCaller } from "@asterism-app/sdk/runtime";
import type { RecordInfo, SessionRecord, SessionSnapshot } from "@asterism-app/sdk/contracts";
import type { ActiveRun } from "./execution.ts";
import type { AuditLog } from "./audit.ts";
import { activityOf } from "./activity.ts";
import {
  Delegation, emptyOutput, ended, summary, subagentParallelism, recentActivity, type DelegateInput, type DelegationInput, type ProcessFrame,
  type TaskCompletion, type TaskSnapshot, type TaskRow, type TaskSummary, type WaitEntry,
} from "./contract.ts";

type Entry = { record: SessionRecord; input: DelegationInput; completion: TaskCompletion | null };
interface Job extends ActiveRun {
  recordId: string;
  controller: AbortController;
  done: Promise<void>;
  resolve(): void;
}
interface PoolDependencies {
  object: ObjectExecutor;
  session: SessionExecutor;
  execute(run: ActiveRun, signal: AbortSignal): Promise<TaskCompletion>;
  audit(runId: string): AuditLog;
  invalidateCard(): void;
  failed(error: unknown): void;
}

/** The pool owns live execution; completed reports are always read from their Delegation records. */
export class SubagentPoolRuntime {
  // IDs locate records across branches; only the current timeline determines which tasks are visible.
  private readonly recordIds = new Map<string, string>();
  private readonly completed = new Map<string, TaskSummary>();
  private readonly jobs = new Map<string, Job>();
  private readonly queue: Job[] = [];
  private readonly active = new Set<Job>();
  private readonly listeners = new Map<string, Set<(finished: boolean) => void>>();
  private readonly pathListeners = new Set<(snapshot: SessionSnapshot) => void>();
  private nextId = 1;
  private signal: AbortSignal | null = null;
  private closed = false;
  private closing?: Promise<void>;

  constructor(private readonly deps: PoolDependencies) {}
  restore(): void {
    const interrupted: { recordId: string; completion: TaskCompletion }[] = [];
    for (const { record, input, completion } of this.records("session")) {
      this.nextId = Math.max(this.nextId, Number(input.id.slice(4)) + 1);
      this.recordIds.set(input.id, record.id);
      let result = completion;
      if (record.pending) {
        result = {
          status: ended("failed", "interrupted", "The previous execution ended before its result was saved."),
          output: emptyOutput(), finishedAt: new Date().toISOString(),
        };
        interrupted.push({ recordId: record.id, completion: result });
      }
      if (!result) throw new PluginApiError("unavailable", `Task ${input.id} has no saved result.`);
      this.completed.set(record.id, summary({ input, ...result, createdAt: record.createdAt }));
    }
    if (interrupted.length) this.deps.session.commit(writer => {
      for (const { recordId, completion } of interrupted) writer.complete(Delegation, recordId, completion);
    });
  }
  private records(scope: "timeline" | "session", ids?: string[]): Entry[] {
    return this.deps.session.snapshot().records.query(Delegation, { scope, source: this.deps.object.ref.id, ids }).map(decoded => {
      if (decoded.status !== "known") throw new PluginApiError("unavailable", "A delegation record could not be decoded.");
      return { record: decoded.record, input: decoded.data.input, completion: decoded.data.output };
    });
  }
  private index(snapshot = this.deps.session.snapshot(), ids?: string[]) {
    return snapshot.records.index({ scope: "timeline", contracts: [Delegation.id], source: this.deps.object.ref.id, ids });
  }
  private visibleRecord(id: string, snapshot?: SessionSnapshot) {
    const recordId = this.recordIds.get(id);
    return recordId === undefined ? undefined : this.index(snapshot, [recordId])[0];
  }
  /** Queries return records in append order; callers address tasks in their own order. */
  private require(ids: string[]): Entry[] {
    const records = ids.flatMap(id => this.recordIds.get(id) ?? []);
    const found = new Map(this.records("timeline", records).map(entry => [entry.input.id, entry]));
    return ids.map(id => {
      const entry = found.get(id);
      if (!entry) throw new PluginApiError("not_found", `Task ${id} is not on this pool's current timeline.`);
      return entry;
    });
  }
  private snapshot(entry: Entry): TaskSnapshot {
    if (!entry.record.pending && entry.completion)
      return { input: entry.input, status: entry.completion.status, output: entry.completion.output,
        createdAt: entry.record.createdAt, finishedAt: entry.completion.finishedAt };
    const live = this.jobs.get(entry.record.id);
    if (live) {
      const snapshot = structuredClone({ ...live.snapshot, createdAt: entry.record.createdAt });
      if (live.accepting && live.startedAt !== null) snapshot.output.usage.elapsedMs = Math.round(performance.now() - live.startedAt);
      // Finished jobs kept after a failed save already hold their final activity; buffers are released by then.
      if (live.snapshot.status.phase !== "finished") snapshot.output.activity = activityOf(live.timeline?.history ?? [], live.live, live.maintenance, live.accepting);
      return snapshot;
    }
    throw new PluginApiError("unavailable", `Task ${entry.input.id} has no live execution or saved result.`);
  }
  private taskSummary(record: RecordInfo): TaskSummary {
    const live = record.pending && this.jobs.get(record.id);
    if (live) return summary(live.snapshot);
    const saved = this.completed.get(record.id);
    if (!saved) throw new PluginApiError("unavailable", "A delegation summary is unavailable.");
    return saved;
  }
  get taskCount(): number { return this.index().length; }
  list(): TaskSummary[] {
    return this.index().map(record => {
      const value = this.taskSummary(record), live = record.pending && this.jobs.get(record.id);
      const usage = { ...value.usage };
      if (live && live.accepting && live.startedAt !== null) usage.elapsedMs = Math.round(performance.now() - live.startedAt);
      return { ...value, createdAt: record.createdAt, status: { ...value.status }, usage };
    });
  }
  rows(): TaskRow[] {
    return this.index().map(record => {
      const { id, name, role, task, status } = this.taskSummary(record);
      return { id, ...(name === undefined ? {} : { name }), role, task, state: status.phase === "finished" ? status.outcome : status.phase };
    });
  }
  name(id: string): string | null {
    const record = this.visibleRecord(id);
    return record ? this.taskSummary(record).name ?? null : null;
  }
  check(id: string): TaskSnapshot { return this.snapshot(this.require([id])[0]!); }
  process(id: string): ProcessFrame {
    const entry = this.require([id])[0]!, run = this.jobs.get(entry.record.id);
    return { task: this.snapshot(entry), queued: run?.accepting ? [...run.queue] : [], error: null };
  }
  get working(): boolean { return this.queue.length > 0 || this.active.size > 0; }
  private subscribe(id: string, listener: (finished: boolean) => void): () => void {
    let listeners = this.listeners.get(id);
    if (!listeners) this.listeners.set(id, listeners = new Set());
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (!listeners.size) this.listeners.delete(id);
    };
  }
  changed(id: string, finished = false): void {
    this.listeners.get(id)?.forEach(listener => listener(finished));
  }
  /** Details follow the selected path. Ordinary appends do not change an existing task's visibility. */
  observe(id: string, refresh: (immediate: boolean) => void): () => void {
    let visible = !!this.visibleRecord(id);
    const path = (snapshot: SessionSnapshot) => {
      const next = !!this.visibleRecord(id, snapshot);
      if (next === visible) return;
      visible = next;
      refresh(true);
    };
    this.pathListeners.add(path);
    const unsubscribe = this.subscribe(id, finished => { if (visible) refresh(finished); });
    return () => { this.pathListeners.delete(path); unsubscribe(); };
  }
  cursorChanged(snapshot: SessionSnapshot) {
    for (const listener of this.pathListeners) listener(snapshot);
  }

  /** A single managed, nonbusy task binds the queue and all active runs to the resource lifetime. */
  async supervise(signal: AbortSignal): Promise<void> {
    if (signal.aborted) return this.close();
    this.signal = signal;
    const stopped = new Promise<void>(resolve => signal.addEventListener("abort", () => {
      void this.close().then(resolve);
    }, { once: true }));
    this.pump();
    await stopped;
  }
  delegate(args: DelegateInput, caller: ToolCaller): TaskSnapshot {
    if (this.closed) throw new PluginApiError("unavailable", "The subagent pool is closing.");
    const { name } = args;
    const input: DelegationInput = { id: `sub-${this.nextId++}`, ...(name === undefined ? {} : { name }), runId: nanoid(), role: args.role, model: args.model ?? null,
      task: args.task, context: args.context ?? null, submittedBy: { id: caller.ref.id, title: caller.title } };
    let resolve!: () => void;
    const job: Job = {
      snapshot: { input, status: { phase: "queued" }, output: emptyOutput(), createdAt: new Date().toISOString(), finishedAt: null },
      recordId: "", controller: new AbortController(), queue: [], timeline: null, maintenance: [], accepting: true, startedAt: null, live: [],
      audit: this.deps.audit(input.runId), done: new Promise<void>(accept => { resolve = accept; }), resolve: () => resolve(),
    };
    job.audit.append({ type: "delegation", input });
    try {
      this.deps.object.commit(writer => {
        job.recordId = writer.begin(Delegation, input);
        this.jobs.set(job.recordId, job);
        this.recordIds.set(input.id, job.recordId);
      });
    } catch (error) { this.jobs.delete(job.recordId); this.recordIds.delete(input.id); throw error; }
    this.queue.push(job);
    this.pump();
    return this.check(input.id);
  }
  /** Queued and running tasks accept input alike; queue admission is internal to the pool. */
  steer(id: string, message: string): void {
    const entry = this.require([id])[0]!, job = this.jobs.get(entry.record.id);
    if (!job?.accepting || job.controller.signal.aborted)
      throw new PluginApiError("conflict", `Task ${id} no longer accepts input.`);
    job.queue.push(message);
    job.audit.append({ type: "steering-queued", message });
    this.changed(id);
  }
  async cancel(id: string, reason = "The task was cancelled."): Promise<TaskSummary> {
    const entry = this.require([id])[0]!, job = this.jobs.get(entry.record.id);
    if (!job || job.snapshot.status.phase === "finished") return summary(this.snapshot(entry));
    if (!this.abandon(job, reason)) job.controller.abort(new Error(reason));
    await job.done;
    const current = this.records("session", [entry.record.id])[0];
    if (!current) throw new PluginApiError("not_found", "The delegation record is unavailable.");
    return summary(this.snapshot(current));
  }
  /** Bind visible tasks once. A wait follows those records even if the cursor leaves their branch. */
  async wait(ids: readonly string[], signal: AbortSignal, publish: (entries: WaitEntry[]) => void = () => {}): Promise<WaitEntry[]> {
    signal.throwIfAborted();
    const tasks = this.require([...new Set(ids)]).map(entry => ({
      recordId: entry.record.id, done: this.jobs.get(entry.record.id)?.done, value: waitEntry(this.snapshot(entry)),
    }));
    const read = () => {
      const pending = tasks.filter(task => task.value.status.phase !== "finished");
      if (pending.length) {
        const entries = this.records("session", pending.map(task => task.recordId));
        const byId = new Map(entries.map(entry => [entry.record.id, entry]));
        for (const task of pending) {
          const entry = byId.get(task.recordId);
          if (!entry) throw new PluginApiError("not_found", "The delegation record is unavailable.");
          task.value = waitEntry(this.snapshot(entry));
        }
      }
      return tasks.map(task => task.value);
    };
    const completion = Promise.all(tasks.map(task => task.done));
    let timer: ReturnType<typeof setTimeout> | undefined;
    const send = () => { timer = undefined; publish(read()); };
    // Publish the selected task's final steps before releasing its runtime buffers.
    const updates = (finished: boolean) => {
      if (finished) { clearTimeout(timer); send(); }
      else timer ??= setTimeout(send, 40);
    };
    const subscriptions = tasks.filter(task => task.value.status.phase !== "finished")
      .map(task => this.subscribe(task.value.id, updates));
    try {
      publish(tasks.map(task => task.value));
      await new Promise<void>((resolve, reject) => {
        const abort = () => { signal.removeEventListener("abort", abort); reject(signal.reason); };
        signal.addEventListener("abort", abort, { once: true });
        void completion.then(() => { signal.removeEventListener("abort", abort); resolve(); }, error => {
          signal.removeEventListener("abort", abort); reject(error);
        });
      });
      return read();
    } finally { for (const unsubscribe of subscriptions) unsubscribe(); clearTimeout(timer); }
  }
  private pump(): void {
    while (!this.closed && this.signal && this.active.size < subagentParallelism && this.queue.length) this.start(this.queue.shift()!);
  }
  private start(job: Job): void {
    this.active.add(job);
    const signal = AbortSignal.any([this.signal!, job.controller.signal]);
    void this.run(job, signal).then(completion => this.finalize(job, completion)).finally(() => {
      this.active.delete(job);
      this.pump();
    });
  }
  private async run(job: Job, signal: AbortSignal): Promise<TaskCompletion> {
    try { return await this.deps.execute(job, signal); }
    catch (error) {
      this.deps.failed(error);
      return { status: ended("failed", "execution_failed", error instanceof Error ? error.message : String(error)),
        output: job.snapshot.output, finishedAt: new Date().toISOString() };
    }
  }
  /** End a task that never left the queue: it records a cancelled outcome without execution or audit. */
  private abandon(job: Job, reason: string): boolean {
    const index = this.queue.indexOf(job);
    if (index < 0) return false;
    this.queue.splice(index, 1);
    job.controller.abort(new Error(reason));
    this.finalize(job, { status: ended("cancelled", "cancelled", reason),
      output: { ...job.snapshot.output, undelivered: job.queue.splice(0) }, finishedAt: new Date().toISOString() });
    return true;
  }
  /** Sole completion path: fill the Delegation record, publish the final state, and release runtime buffers. */
  private finalize(job: Job, completion: TaskCompletion): void {
    job.accepting = false;
    let saved = false;
    try {
      // The host projects the completed record during commit, before the call returns.
      this.completed.set(job.recordId, summary({ ...job.snapshot, ...completion }));
      this.deps.session.commit(writer => { writer.complete(Delegation, job.recordId, completion); });
      Object.assign(job.snapshot, completion);
      saved = true;
    } catch (error) {
      this.completed.delete(job.recordId);
      job.snapshot.output = completion.output;
      job.snapshot.status = ended("failed", "finalization_failed", error instanceof Error ? error.message : String(error));
      job.snapshot.finishedAt = new Date().toISOString();
      this.deps.failed(error);
    } finally {
      try {
        if (!saved) this.deps.invalidateCard();
        this.changed(job.snapshot.input.id, true);
      } finally {
        job.timeline = null; job.live = []; job.queue = []; job.maintenance = [];
        if (saved) this.jobs.delete(job.recordId);
        job.resolve();
      }
    }
  }
  close(): Promise<void> {
    if (this.closing) return this.closing;
    this.closed = true;
    const reason = "The subagent pool was closed.";
    for (const job of [...this.queue]) this.abandon(job, reason);
    for (const job of this.active) job.controller.abort(new Error(reason));
    return this.closing = Promise.all([...this.jobs.values()].map(job => job.done)).then(() => {});
  }
}

function waitEntry(task: TaskSnapshot): WaitEntry {
  const { activity } = task.output;
  return { ...summary(task), activity: activity.slice(-recentActivity), steps: activity.length };
}
