import type { Terminal } from "@xterm/xterm";
import type { ScreenFrame } from "./contract.ts";

/** Stay below the backend low-water mark so a partial acknowledgment cannot block resumption. */
const ACK_CHUNK = 4096;

/** One screen attachment owns a serial xterm write queue and its output acknowledgments. */
export class ScreenWriter {
  private readonly pending: ScreenFrame[] = [];
  private writing = false;
  private disposed = false;
  private pendingAck = 0;

  constructor(private readonly terminal: Pick<Terminal, "write" | "reset" | "resize">,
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
      if (frame.type === "reset") this.terminal.reset();
      if (frame.type !== "output") this.terminal.resize(frame.cols, frame.rows);
      if (frame.type === "resize") continue;
      this.writing = true;
      this.terminal.write(frame.data, () => {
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
  }
}
