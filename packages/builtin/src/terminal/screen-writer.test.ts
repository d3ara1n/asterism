import { describe, expect, it, vi } from "vitest";
import { ScreenWriter } from "./screen-writer.ts";

describe("terminal frame consumption order", () => {
  it("counts only completed output across a reset and resizes between writes", () => {
    const events: string[] = [];
    const writes: (() => void)[] = [];
    const writer = new ScreenWriter({
      reset: () => { events.push("reset"); },
      resize: (cols, rows) => { events.push(`resize:${cols}x${rows}`); },
      write: (data, done) => { events.push(`write:${data[0]}`); writes.push(done!); },
    }, chars => events.push(`ack:${chars}`));
    writer.receive({ type: "output", data: "a".repeat(3000) });
    writer.receive({ type: "reset", cols: 100, rows: 28, data: "snapshot".repeat(1000) });
    writer.receive({ type: "resize", cols: 80, rows: 24 });
    writer.receive({ type: "output", data: "b".repeat(2000) });
    expect(events).toEqual(["write:a"]);
    writes.shift()!();
    expect(events.slice(1)).toEqual(["reset", "resize:100x28", "write:s"]);
    writes.shift()!();
    expect(events.slice(4)).toEqual(["resize:80x24", "write:b"]);
    writes.shift()!();
    expect(events.slice(6)).toEqual(["ack:5000"]);
  });

  it("does not acknowledge or write queued output after its channel closes", () => {
    let complete!: () => void;
    const ack = vi.fn();
    const write = vi.fn((_data: string | Uint8Array, done?: () => void) => { complete = done!; });
    const writer = new ScreenWriter({ reset() {}, resize() {}, write }, ack);
    writer.receive({ type: "output", data: "a".repeat(6000) });
    writer.receive({ type: "output", data: "second" });
    writer.dispose();
    complete();
    expect(write).toHaveBeenCalledTimes(1);
    expect(ack).not.toHaveBeenCalled();
  });
});
