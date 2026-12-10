import { describe, expect, it } from "vitest";
import { createLatestValueQueue } from "./optimistic-value";

function deferred() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

describe("createLatestValueQueue", () => {
  it("coalesces rapid updates while a write is in flight so the latest value wins", async () => {
    const calls: string[] = [];
    const first = deferred();
    const second = deferred();
    const queue = createLatestValueQueue<string>(async value => {
      calls.push(value);
      if (value === "a") await first.promise;
      if (value === "c") await second.promise;
    });

    const p1 = queue.enqueue("a");
    const p2 = queue.enqueue("b");
    const p3 = queue.enqueue("c");
    expect(p1).toBe(p2);
    expect(p2).toBe(p3);
    expect(calls).toEqual(["a"]);

    first.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toEqual(["a", "c"]);

    second.resolve();
    await p3;
    expect(calls).toEqual(["a", "c"]);
  });

  it("continues draining newer queued writes even if an earlier commit rejects", async () => {
    const calls: boolean[] = [];
    const first = deferred();
    const queue = createLatestValueQueue<boolean>(async value => {
      calls.push(value);
      if (value) await first.promise;
    });

    const running = queue.enqueue(true);
    queue.enqueue(false);
    first.reject(new Error("boom"));
    await running;
    expect(calls).toEqual([true, false]);
  });

  it("runs a value enqueued in the microtask immediately after the previous drain settles", async () => {
    const calls: string[] = [];
    const first = deferred();
    const queue = createLatestValueQueue<string>(async value => {
      calls.push(value);
      if (value === "a") await first.promise;
    });

    const p1 = queue.enqueue("a");
    first.resolve();
    let p2!: Promise<void>;
    await Promise.resolve().then(() => {
      p2 = queue.enqueue("b");
    });
    await Promise.all([p1, p2]);
    expect(calls).toEqual(["a", "b"]);
  });

  it("recovers cleanly if commit throws synchronously", async () => {
    const calls: string[] = [];
    const queue = createLatestValueQueue<string>(value => {
      calls.push(value);
      if (value === "a") throw new Error("sync boom");
      return Promise.resolve();
    });

    await queue.enqueue("a");
    await queue.enqueue("b");
    expect(calls).toEqual(["a", "b"]);
  });
});
