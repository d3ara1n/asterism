import * as pty from "node-pty";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import { descendantsOf } from "../process-tree.ts";
import type { TerminalReadSource, TerminalSessions } from "@asterism-app/sdk/runtime";
import type { ShellSettings } from "@asterism-app/sdk/contracts";
import { resolveShell } from "../profiles.ts";
import { prepareLaunch, type IntegrationMode } from "./integration.ts";
import { HeadlessScreen } from "./screen.ts";
import { inactiveStatus, type TerminalConfig, type TerminalDown, type TerminalState, type TerminalStatus, type TerminalUp } from "@asterism-app/sdk/contracts";

const execute = promisify(execFile);
/** Output batching: combines PTY chunks arriving within a short interval into one frame; delivers immediately when a frame exceeds the limit. */
const BATCH_MS = 5, BATCH_CHARACTERS = 64 * 1024;
/** Collects shell feedback after model input, then observes state. */
const INPUT_OBSERVATION_MS = 250;
/** Flow-control watermarks: pause the PTY when unparsed and unacknowledged characters exceed the high-water mark; resume at the low-water mark. */
const HIGH_WATERMARK = 100_000, LOW_WATERMARK = 5_000;
/** Maximum wait for the first marker from injected integration; timeout falls back to no state detection. */
const HANDSHAKE_MS = 10_000, NATIVE_HANDSHAKE_MS = 3_000;
/** Instance termination: grace period after SIGHUP and maximum wait after forced termination. */
const HANGUP_GRACE_MS = 2_000, KILL_WAIT_MS = 2_000;
const DEFAULT_COLS = 100, DEFAULT_ROWS = 28;

import { TerminalError, type TerminalViewer } from "@asterism-app/sdk/runtime";

interface InstanceHooks {
  output(data: string): void;
  resize(cols: number, rows: number): void;
  changed(status: TerminalStatus): void;
  aliveChanged(alive: boolean): void;
}

/** One shell process and its backend screen; retains the final screen for reading after exit until replaced or closed. */
export class ShellInstance {
  private readonly screen: HeadlessScreen;
  private process?: pty.IPty;
  private alive = false;
  private paused = false;
  private readonly nonce = randomUUID();
  private mode: IntegrationMode = "none";
  private ready = false;
  private submittedBeforePrompt = false;
  private watchdog?: ReturnType<typeof setTimeout>;
  private chain = Promise.resolve();
  private pending = "";
  private batch?: ReturnType<typeof setTimeout>;
  private parsing = 0;
  private backlog = 0;
  private readonly waiters = new Set<() => void>();
  private readonly lifetime = new AbortController();
  private disposing?: Promise<void>;
  private exited = Promise.resolve();
  private statusValue: TerminalStatus = { ...inactiveStatus, state: "starting" };

  constructor(private readonly config: TerminalConfig, private readonly settings: () => ShellSettings, private readonly root: string,
    private readonly hooks: InstanceHooks, size: { cols: number; rows: number }) {
    this.screen = new HeadlessScreen(size);
    const { terminal } = this.screen;
    terminal.parser.registerOscHandler(133, data => this.promptMark(data));
    terminal.parser.registerOscHandler(633, data => this.property(data));
    terminal.parser.registerOscHandler(7, data => this.location(data));
    // The backend is the sole sender of terminal-protocol automatic replies; the frontend copy forwards only user input.
    terminal.onData(data => { if (this.alive) this.process!.write(data); });
  }
  get status(): TerminalStatus { return { ...this.statusValue }; }
  get running(): boolean { return this.alive; }
  get applicationCursor(): boolean { return this.screen.terminal.modes.applicationCursorKeysMode; }
  get size() { return this.screen.size; }

  private setState(state: TerminalState, extra: Partial<TerminalStatus> = {}) {
    if (this.lifetime.signal.aborted) return;
    const next = { ...this.statusValue, ...extra, state };
    if (Object.entries(next).every(([key, value]) => this.statusValue[key as keyof TerminalStatus] === value)) return;
    this.statusValue = next;
    this.hooks.changed(this.status);
    for (const waiter of [...this.waiters]) waiter();
  }
  /** Injected integration requires a nonce; native integration accepts standard markers without a nonce. */
  private trusted(params: string[]): string[] | null {
    if (this.mode === "none") return null;
    if (this.mode === "injected") return params.at(-1) === this.nonce ? params.slice(0, -1) : null;
    return params;
  }
  private promptMark(data: string): boolean {
    const [kind, ...rest] = data.split(";");
    const params = this.trusted(rest);
    if (!params) return true;
    if (!this.statusValue.integration) clearTimeout(this.watchdog);
    let state = this.statusValue.state;
    const extra: Partial<TerminalStatus> = { integration: true };
    if (kind === "A") {
      const initial = !this.ready;
      this.ready = true;
      // Input submitted before the first prompt remains in the shell queue; the prompt cannot establish readiness.
      state = initial && this.submittedBeforePrompt ? "unknown" : "idle";
    } else if (kind === "C") state = "running";
    else if (kind === "D") {
      const code = Number(params[0]);
      extra.lastExitCode = Number.isFinite(code) && params[0] !== "" ? code : null;
    }
    this.setState(state, extra);
    return true;
  }
  private property(data: string): boolean {
    const [kind, ...rest] = data.split(";");
    if (kind !== "P" || this.mode !== "injected" || rest[0] !== this.nonce) return true;
    const value = rest.slice(1).join(";");
    if (value.startsWith("Cwd=")) this.setState(this.statusValue.state, { cwd: value.slice(4) });
    return true;
  }
  private location(data: string): boolean {
    if (this.mode !== "native") return true;
    try { const url = new URL(data); if (url.protocol === "file:") this.setState(this.statusValue.state, { cwd: decodeURIComponent(url.pathname) }); }
    catch { /* Ignore invalid OSC 7. */ }
    return true;
  }

  async start(): Promise<void> {
    try {
      const shell = await resolveShell({ ...this.settings(), selected: this.config.profile });
      const launch = await prepareLaunch(shell, this.root, this.nonce);
      this.lifetime.signal.throwIfAborted();
      this.mode = launch.mode;
      let resolveExit!: () => void;
      this.exited = new Promise<void>(resolve => { resolveExit = resolve; });
      try {
        this.process = pty.spawn(shell.executable, launch.args, { name: "xterm-256color", ...this.size,
          cwd: this.config.cwd, env: launch.env });
      } catch (error) { resolveExit(); throw error; }
      this.alive = true;
      this.process.onData(data => this.receive(data));
      this.process.onExit(({ exitCode }) => {
        this.alive = false;
        clearTimeout(this.watchdog);
        this.flush();
        void this.chain.then(() => { this.setState("exited", { exitCode }); resolveExit(); });
        this.hooks.aliveChanged(false);
      });
      this.ready = launch.mode === "none";
      this.setState(this.ready ? "unknown" : "starting", { shell: shell.executable });
      this.hooks.aliveChanged(true);
      if (this.ready) return;
      this.watchdog = setTimeout(() => {
        if (this.statusValue.integration || !this.alive) return;
        // Integration did not load (rc errors, exec replacing the shell, etc.); fall back to no state detection.
        this.ready = true;
        this.setState("unknown", { integration: false });
      }, launch.mode === "injected" ? HANDSHAKE_MS : NATIVE_HANDSHAKE_MS);
    } catch (error) {
      if (!this.lifetime.signal.aborted) this.setState("failed", { error: error instanceof Error ? error.message : String(error) });
      throw error;
    }
  }

  private receive(data: string) {
    this.pending += data;
    if (this.pending.length >= BATCH_CHARACTERS) this.flush();
    else this.batch ??= setTimeout(() => this.flush(), BATCH_MS);
  }
  private flush() {
    clearTimeout(this.batch); this.batch = undefined;
    if (!this.pending) return;
    const data = this.pending;
    this.pending = "";
    this.parsing += data.length;
    this.regulate();
    this.chain = this.chain.then(() => new Promise<void>(resolve => {
      this.screen.write(data, () => {
        this.parsing -= data.length;
        if (!this.lifetime.signal.aborted) this.hooks.output(data);
        this.regulate();
        resolve();
      });
    }));
  }
  /** Backend parsing backlog and frontend unacknowledged characters jointly determine whether to pause the PTY. */
  setBacklog(chars: number) { this.backlog = chars; this.regulate(); }
  private regulate() {
    if (!this.alive) return;
    const total = this.parsing + this.backlog;
    if (!this.paused && total > HIGH_WATERMARK) { this.paused = true; this.process!.pause(); }
    else if (this.paused && total < LOW_WATERMARK) { this.paused = false; this.process!.resume(); }
  }

  write(data: string | Buffer) {
    if (!this.alive) throw new TerminalError("terminal_exited", "The shell has exited.");
    const text = typeof data === "string" ? data : "";
    if (/[\r\n]/u.test(text)) {
      if (!this.ready) this.submittedBeforePrompt = true;
      // After submission, the old prompt no longer establishes readiness; new shell markers confirm execution or a return to the prompt.
      if (this.statusValue.state === "idle") this.setState("unknown");
    }
    this.process!.write(data);
  }
  async input(data: string, signal: AbortSignal): Promise<TerminalStatus> {
    const combined = AbortSignal.any([signal, this.lifetime.signal]);
    combined.throwIfAborted();
    this.write(data);
    try { await delay(INPUT_OBSERVATION_MS, undefined, { signal: combined }); }
    catch (error) { combined.throwIfAborted(); throw error; }
    return this.enqueue(() => {
      combined.throwIfAborted();
      return this.status;
    });
  }
  resize(cols: number, rows: number) {
    this.enqueue(() => {
      if (cols === this.size.cols && rows === this.size.rows) return;
      this.screen.terminal.resize(cols, rows);
      if (this.alive) this.process!.resize(cols, rows);
      this.hooks.resize(cols, rows);
    });
  }
  /** Executes on the output parsing chain: earlier output has entered the screen, and later output has not. */
  enqueue<T>(work: () => T): Promise<T> {
    this.flush();
    const result = this.chain.then(work);
    this.chain = result.then(() => {}, () => {});
    return result;
  }
  snapshot() {
    return this.screen.snapshot();
  }

  read(source: TerminalReadSource, offset?: number, limit?: number) {
    return this.enqueue(() => ({ ...this.status, ...this.screen.read(source, offset, limit) }));
  }
  image() {
    return this.enqueue(() => this.screen.image());
  }
  waitIdle(timeout: number | undefined, signal: AbortSignal): Promise<string> {
    const check = () => {
      const state = this.statusValue.state;
      if (state === "idle") return "idle";
      if (state === "exited" || state === "failed") return state;
      if (state === "unknown" && this.ready && !this.statusValue.integration) return "unsupported";
      return null;
    };
    const combined = AbortSignal.any([signal, this.lifetime.signal]);
    combined.throwIfAborted();
    const current = check();
    if (current) return Promise.resolve(current);
    return new Promise((resolve, reject) => {
      const cleanup = () => { clearTimeout(timer); this.waiters.delete(update); combined.removeEventListener("abort", abort); };
      const update = () => { const value = check(); if (value) { cleanup(); resolve(value); } };
      const abort = () => { cleanup(); reject(combined.reason); };
      const timer = timeout === undefined ? undefined : setTimeout(() => { cleanup(); resolve("timeout"); }, timeout * 1000);
      this.waiters.add(update); combined.addEventListener("abort", abort, { once: true });
    });
  }
  dispose(): Promise<void> {
    if (this.disposing) return this.disposing;
    this.lifetime.abort(new TerminalError("terminal_closed", "The terminal was closed."));
    clearTimeout(this.watchdog); clearTimeout(this.batch);
    this.disposing = (async () => {
      try {
        if (this.alive && this.process) {
          if (this.paused) { this.paused = false; this.process.resume(); }
          await terminate(this.process, this.exited);
        }
        await this.chain;
      } finally { this.screen.terminal.dispose(); }
    })();
    return this.disposing;
  }
}



const within = (promise: Promise<void>, ms: number) => Promise.race([promise.then(() => true), new Promise<boolean>(resolve => setTimeout(() => resolve(false), ms))]);
/**
 * Hang up first so the shell and foreground program exit according to their own semantics (writing history, cleaning temporary files); force termination of remaining descendants after the grace period.
 * Snapshot descendants from the process table before hanging up: after shell exit they are reparented to init and can no longer be traced through the parent.
 */
async function terminate(process: pty.IPty, exited: Promise<void>) {
  if (globalThis.process.platform === "win32") {
    try { process.kill(); } catch { /* Already exited. */ }
    if (await within(exited, HANGUP_GRACE_MS)) return;
    try { await execute("taskkill", ["/PID", String(process.pid), "/T", "/F"]); } catch { /* The process may have exited. */ }
    if (!await within(exited, KILL_WAIT_MS)) throw new Error("The shell process did not exit.");
    return;
  }
  const descendants = await descendantsOf(process.pid).catch(() => []);
  try { process.kill("SIGHUP"); } catch { /* Already exited. */ }
  const clean = await within(exited, HANGUP_GRACE_MS);
  for (const pid of descendants) {
    try { globalThis.process.kill(pid, "SIGKILL"); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error; }
  }
  if (clean) return;
  try { process.kill("SIGKILL"); } catch { /* Already exited. */ }
  if (!await within(exited, KILL_WAIT_MS)) throw new Error("The shell process did not exit.");
}

interface ScreenState { viewer: TerminalViewer; includeStatus: boolean; live: boolean; unacked: number }

/**
 * Reopenable terminal session; the owning plugin chooses when to start, close, and dispose it.
 * Status observers follow the instance independently of screen snapshots and output flow control.
 */
export class SharedTerminal {
  private instance: ShellInstance | null = null;
  private launching: Promise<void> | null = null;
  private readonly statusViewers = new Set<TerminalViewer>();
  private readonly screens = new Set<ScreenState>();
  private size = { cols: DEFAULT_COLS, rows: DEFAULT_ROWS };
  private closed = false;
  private liveShells = 0;
  constructor(private readonly config: TerminalConfig, private readonly settings: () => ShellSettings, private readonly root: string,
    private readonly events: Parameters<TerminalSessions["create"]>[1], private readonly released: () => void = () => {}) {}
  get status(): TerminalStatus { return this.instance?.status ?? { ...inactiveStatus }; }
  get started(): boolean { return this.instance !== null; }

  /** Opens the shell; a no-op while running, and replaces exited or failed instances with a new one. */
  start(): Promise<void> {
    if (this.closed) return Promise.reject(new TerminalError("terminal_removed", "The terminal session was disposed."));
    if (this.launching) return this.launching;
    if (this.instance && this.instance.running) return Promise.resolve();
    const previous = this.instance;
    if (previous) void previous.dispose().catch(error => this.events.log("Terminal cleanup failed.", error));
    const instance: ShellInstance = this.instance = new ShellInstance(this.config, this.settings, this.root, this.hooks(() => instance), this.size);
    this.instanceChanged();
    const launching = this.launching = instance.start().catch((error: unknown) => {
      if (this.instance === instance) this.events.failed(error);
      throw error;
    }).finally(() => { if (this.launching === launching) this.launching = null; });
    return launching;
  }
  private hooks(current: () => ShellInstance): InstanceHooks {
    return {
      aliveChanged: alive => {
        // A replacement may start while the previous shell is still closing. Report the terminal once, until all exit.
        const wasAlive = this.liveShells > 0;
        this.liveShells += alive ? 1 : -1;
        const isAlive = this.liveShells > 0;
        if (wasAlive === isAlive) return;
        try { this.events.aliveChanged?.(isAlive); }
        catch (error) { this.events.log("Terminal activity could not be published.", error); }
      },
      output: data => {
        if (this.instance !== current()) return;
        for (const state of this.screens) if (state.live) { state.unacked += data.length; this.send(state.viewer, { type: "output", data }); }
        this.updateBacklog();
      },
      resize: (cols, rows) => {
        if (this.instance !== current()) return;
        this.size = { cols, rows };
        for (const state of this.screens) if (state.live) this.send(state.viewer, { type: "resize", cols, rows });
      },
      changed: status => {
        if (this.instance !== current()) return;
        for (const viewer of this.statusViewers) this.send(viewer, { type: "status", status });
        for (const state of this.screens) if (state.live && state.includeStatus) this.send(state.viewer, { type: "status", status });
      },
    };
  }
  private send(viewer: TerminalViewer, frame: TerminalDown) {
    try { viewer.send(frame); } catch { this.detach(viewer); }
  }
  private updateBacklog() {
    let backlog = 0;
    for (const screen of this.screens) backlog = Math.max(backlog, screen.unacked);
    this.instance?.setBacklog(backlog);
  }
  private instanceChanged() {
    for (const viewer of this.statusViewers) this.send(viewer, { type: "status", status: this.status });
    for (const screen of this.screens) this.replay(screen);
    // Writes already queued at a screen are acknowledged on that same attachment, even after a restart.
    this.updateBacklog();
  }
  /** Send a snapshot on the parsing chain before allowing subsequent output onto this screen. */
  private replay(state: ScreenState) {
    const instance = this.instance;
    state.live = false;
    const reset = () => {
      if (this.instance !== instance || !this.screens.has(state)) return;
      const snapshot = instance ? instance.snapshot() : { ...this.size, data: "" };
      this.send(state.viewer, { type: "reset", ...snapshot });
      if (state.includeStatus) this.send(state.viewer, { type: "status", status: this.status });
      state.live = true;
    };
    if (instance) void instance.enqueue(reset);
    else reset();
  }
  /** Ends the current instance and returns to unopened; the resource object remains and can be reopened. */
  async close(): Promise<void> {
    const instance = this.instance;
    this.instance = null; this.launching = null;
    this.instanceChanged();
    await instance?.dispose();
  }
  dispose(): Promise<void> {
    if (!this.closed) this.released();
    this.closed = true;
    this.statusViewers.clear();
    this.screens.clear();
    const instance = this.instance;
    this.instance = null;
    return instance?.dispose() ?? Promise.resolve();
  }

  attach(viewer: TerminalViewer, stream: "status"): void;
  attach(viewer: TerminalViewer, stream?: "screen"): (message: TerminalUp) => void;
  attach(viewer: TerminalViewer, stream?: "status" | "screen") {
    if (stream === "status") {
      this.statusViewers.add(viewer);
      this.send(viewer, { type: "status", status: this.status });
      return;
    }
    const state: ScreenState = { viewer, includeStatus: stream === undefined, live: false, unacked: 0 };
    this.screens.add(state);
    this.replay(state);
    return (message: TerminalUp) => this.receive(state, message);
  }
  detach(viewer: TerminalViewer) {
    this.statusViewers.delete(viewer);
    for (const state of this.screens) if (state.viewer === viewer) this.screens.delete(state);
    this.updateBacklog();
  }
  private receive(state: ScreenState, message: TerminalUp) {
    if (!this.screens.has(state)) return;
    const instance = this.instance;
    switch (message.type) {
      case "input":
        if (instance?.running && typeof message.data === "string") instance.write(message.data);
        return;
      case "binary":
        if (instance?.running && typeof message.data === "string") instance.write(Buffer.from(message.data, "latin1"));
        return;
      case "resize": {
        const cols = Math.max(2, Math.min(500, Math.floor(Number(message.cols)) || 0));
        const rows = Math.max(1, Math.min(200, Math.floor(Number(message.rows)) || 0));
        if (instance) instance.resize(cols, rows);
        else this.size = { cols, rows };
        return;
      }
      case "ack":
        state.unacked = Math.max(0, state.unacked - (Number(message.chars) || 0));
        this.updateBacklog();
        return;
      case "refresh": this.replay(state);
    }
  }

  /** Input starts an unopened shell; exited or failed instances require an explicit start. */
  async input(data: string, signal: AbortSignal): Promise<TerminalStatus> {
    if (!this.instance) {
      try { await this.start(); }
      catch (error) { throw new TerminalError("terminal_failed", `The shell could not be started: ${error instanceof Error ? error.message : String(error)}`); }
    } else if (this.launching) await this.launching.catch(() => {});
    signal.throwIfAborted();
    const instance = this.instance;
    if (!instance) throw new TerminalError("terminal_closed", "The terminal was closed.");
    if (!instance.running) throw new TerminalError("terminal_exited", "The shell has exited.");
    return instance.input(data, signal);
  }
  get applicationCursor(): boolean { return this.instance?.applicationCursor ?? false; }
  private require(): ShellInstance {
    if (!this.instance) throw new TerminalError("terminal_inactive", "The terminal has not been started.");
    return this.instance;
  }
  read(source: TerminalReadSource, offset?: number, limit?: number) { return this.require().read(source, offset, limit); }
  image() { return this.require().image(); }
  async waitIdle(timeout: number | undefined, signal: AbortSignal) {
    const started = performance.now();
    const reason = this.instance ? await this.instance.waitIdle(timeout, signal) : "inactive";
    return { reason, ...this.status, elapsedMs: Math.round(performance.now() - started) };
  }
}
