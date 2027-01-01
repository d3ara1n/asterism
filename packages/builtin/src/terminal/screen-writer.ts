import type { Terminal } from "@xterm/xterm";
import type { ScreenFrame } from "./contract.ts";

/** Stay below the backend low-water mark so a partial acknowledgment cannot block resumption. */
const ACK_CHUNK = 4096;

interface Screen {
  terminal: Pick<Terminal, "write" | "resize">;
  dispose(): void;
}

/** The attachment owns the write queue and acknowledgments; each screen owns its parser. */
export class ScreenWriter {
  private readonly pending: ScreenFrame[] = [];
  private screen: Screen | null = null;
  private writing = false;
  private disposed = false;
  private pendingAck = 0;

  constructor(private readonly open: (cols: number, rows: number) => Screen,
    private readonly acknowledge: (chars: number) => void) {}

  receive(frame: ScreenFrame) {
    if (this.disposed) return;
    this.pending.push(frame);
    this.drain();
  }

  private drain() {
    if (this.writing) return;
    while (this.pending.length) {
      const frame = this.pending.shift()!;
      if (frame.type === "inactive" || frame.type === "reset") {
        // xterm.reset() keeps partial control sequences. Never carry them into a new screen.
        this.screen?.dispose();
        this.screen = null;
        if (frame.type === "inactive") continue;
        this.screen = this.open(frame.cols, frame.rows);
        if (!frame.data) continue;
      }
      if (!this.screen) throw new Error("Terminal output or resize arrived without a screen.");
      if (frame.type === "resize") {
        this.screen.terminal.resize(frame.cols, frame.rows);
        continue;
      }
      this.writing = true;
      this.screen.terminal.write(frame.data, () => {
        if (this.disposed) return;
        this.writing = false;
        if (frame.type === "output") {
          this.pendingAck += frame.data.length;
          if (this.pendingAck >= ACK_CHUNK) {
            this.acknowledge(this.pendingAck);
            this.pendingAck = 0;
          }
        }
        this.drain();
      });
      return;
    }
  }

  /** Closing the screen channel releases its backlog, including unconsumed frames. */
  dispose() {
    this.disposed = true;
    this.pending.length = 0;
    this.screen?.dispose();
    this.screen = null;
  }
}
