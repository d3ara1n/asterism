import { Terminal } from "@xterm/xterm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { ScreenWriter } from "./screen-writer.ts";

const blank = { type: "reset", cols: 100, rows: 28, data: "" } as const;

describe("terminal frame consumption order", () => {
  it("continues a split control sequence only within the same shell", async () => {
    let terminal!: Terminal;
    const writer = new ScreenWriter((cols, rows) => {
      const instance = terminal = new Terminal({ cols, rows, allowProposedApi: true });
      return { terminal: instance, dispose: () => instance.dispose() };
    }, vi.fn());
    onTestFinished(() => writer.dispose());
    const parsed = () => new Promise<void>(resolve => terminal.write("", resolve));
    const line = () => terminal.buffer.active.getLine(0)!.translateToString(true);
    writer.receive(blank);
    writer.receive({ type: "output", data: "\x1b[3" });
    await parsed();
    writer.receive({ type: "output", data: "1mX\x1b[3" });
    await parsed();
    expect(line()).toBe("X");
    writer.receive(blank);
    writer.receive({ type: "output", data: "1mX" });
    await parsed();
    expect(line()).toBe("1mX");
  });

  it("counts only completed output across a reset and resizes between writes", () => {
    const events: string[] = [];
    const writes: (() => void)[] = [];
    const writer = new ScreenWriter((cols, rows) => {
      events.push(`open:${cols}x${rows}`);
      return {
        terminal: {
          resize: (cols, rows) => { events.push(`resize:${cols}x${rows}`); },
          write: (data, done) => { events.push(`write:${data[0]}`); writes.push(done!); },
        },
        dispose() { events.push("dispose"); },
      };
    }, chars => events.push(`ack:${chars}`));
    writer.receive(blank);
    writer.receive({ type: "output", data: "a".repeat(3000) });
    writer.receive({ type: "reset", cols: 120, rows: 32, data: "snapshot".repeat(1000) });
    writer.receive({ type: "resize", cols: 80, rows: 24 });
    writer.receive({ type: "output", data: "b".repeat(2000) });
    writer.receive({ type: "inactive" });
    expect(events.splice(0)).toEqual(["open:100x28", "write:a"]);
    writes.shift()!();
    expect(events.splice(0)).toEqual(["dispose", "open:120x32", "write:s"]);
    writes.shift()!();
    expect(events.splice(0)).toEqual(["resize:80x24", "write:b"]);
    writes.shift()!();
    expect(events).toEqual(["ack:5000", "dispose"]);
  });

  it("does not acknowledge or write queued output after its channel closes", () => {
    let complete!: () => void;
    const ack = vi.fn();
    const write = vi.fn((_data: string | Uint8Array, done?: () => void) => { complete = done!; });
    const writer = new ScreenWriter(() => ({ terminal: { resize() {}, write }, dispose() {} }), ack);
    writer.receive(blank);
    writer.receive({ type: "output", data: "a".repeat(6000) });
    writer.receive({ type: "output", data: "second" });
    writer.dispose();
    complete();
    expect(write).toHaveBeenCalledTimes(1);
    expect(ack).not.toHaveBeenCalled();
  });
});
