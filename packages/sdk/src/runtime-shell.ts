import type { CallResult } from "./runtime-contracts.ts";
import type { ExecResult, ShellSettings, ShellProfileList } from "./shell.ts";
import type { TerminalSessions } from "./runtime-terminal.ts";

export interface ShellProfiles { get(): ShellSettings; list(): Promise<ShellProfileList> }
/** One noninteractive shell command with piped output and its own process lifetime. */
export interface ShellExecution {
  execute(cwd: string, args: { command: string; timeout?: number }, options: {
    signal: AbortSignal; publish(data: ExecResult): void;
    /** Per-invocation additions and foreground lifetime. On Unix the PID is the new session leader. */
    env?: Readonly<Record<string, string>>;
    onSpawn?(pid: number, lifetime: AbortSignal): void;
  }): Promise<CallResult<ExecResult>>;
}
/** Host shell capabilities share configured profiles; plugins own how they compose commands and terminal sessions. */
export interface ShellServices extends ShellExecution {
  readonly profiles: ShellProfiles;
  readonly terminals: TerminalSessions;
  /** Synchronously snapshots shell selection, profile arguments and environment overrides.
   * Executions use that configuration with the same plugin/host lifetime and caller cancellation.
   * Executable discovery and external files remain execution-time OS inputs; direct service execution reads current settings.
   */
  capture(): ShellExecution;
}
