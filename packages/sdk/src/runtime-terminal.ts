import type { TerminalConfig, TerminalDown, TerminalUp, TerminalStatus, TerminalImage } from "./terminal.ts";

export interface TerminalViewer { send(frame: TerminalDown): void }
export class TerminalError extends Error { constructor(readonly code: string, message: string) { super(message); } }
/** `history` is a compatibility alias for `buffer`. */
export type TerminalReadSource = "screen" | "buffer" | "raw" | "history";
export interface InteractiveTerminal {
  readonly status: TerminalStatus;
  readonly started: boolean;
  readonly applicationCursor: boolean;
  start(): Promise<void>;
  close(): Promise<void>;
  dispose(): Promise<void>;
  /** Deliver the current status and changes without a screen snapshot, input or output backpressure. */
  attach(viewer: TerminalViewer, stream: "status"): void;
  /** Start with an ordered screen reset, or inactive if there is no shell instance.
   * Omit the stream to also receive status frames.
   * Acknowledge output characters for the lifetime of this attachment, including across
   * resets. Detaching releases any outstanding acknowledgments. */
  attach(viewer: TerminalViewer, stream?: "screen"): (message: TerminalUp) => void;
  detach(viewer: TerminalViewer): void;
  input(data: string, signal: AbortSignal): Promise<TerminalStatus>;
  read(source: TerminalReadSource, offset?: number, limit?: number): Promise<TerminalStatus & {
    source: TerminalReadSource; text: string; cols: number; rows: number;
    cursor: { x: number; y: number }; offset: number; nextOffset: number; truncated: boolean;
    /** Buffer reads include its active type, retained row count, and the screen's first row at read time. */
    buffer?: "normal" | "alternate"; totalRows?: number; screenOffset?: number;
  }>;
  image(): Promise<TerminalImage>;
  waitIdle(timeout: number | undefined, signal: AbortSignal): Promise<TerminalStatus & { reason: string; elapsedMs: number }>;
}
export interface TerminalSessions {
  create(config: TerminalConfig, events: {
    /** Whether this terminal owns a live shell process, independent of viewers or foreground command state. */
    aliveChanged?(alive: boolean): void;
    failed(error: unknown): void;
    log(message: string, error: unknown): void;
  }): InteractiveTerminal;
}
