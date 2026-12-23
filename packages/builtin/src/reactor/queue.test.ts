import { expect, it } from "vitest";
import { RunQueue } from "./queue.ts";

it("keeps a cancelled run's slot until it settles and skips cancelled waiting inputs in FIFO order", () => {
  const queue = new RunQueue();
  for (const id of ["a", "b", "c", "d", "e"]) queue.enqueue(id);
  const first = queue.take(2)!, second = queue.take(2)!;
  queue.cancel("a");
  queue.cancel("c");
  expect(first.signal.aborted).toBe(true);
  expect(second.signal.aborted).toBe(false);
  expect(queue.take(2)).toBeUndefined();
  queue.release("a");
  expect(queue.take(1)).toBeUndefined();
  expect(queue.take(2)?.id).toBe("d");
  queue.release("b");
  expect(queue.take(2)?.id).toBe("e");
});
