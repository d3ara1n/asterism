import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import { readTodoWindow } from "./read-window.ts";
import { TodoStore } from "./store.ts";

it("continues from the refreshed prefix even when scrolling before a shorter refresh resolves", async () => {
  const db = new DatabaseSync(":memory:");
  try {
    const store = new TodoStore(db);
    const list = store.createList({ title: "Work", maxCompletedItems: null });
    const user = { kind: "user" } as const;
    for (let i = 0; i < 701; i++) store.create(list.id, { title: `Task ${i}`, content: "" }, user);
    const expected = store.referenceItems(list.id).map(task => task.id);
    // The card had read 600 rows. A content edit triggers a refresh without changing their order.
    store.write(list.id, expected[0]!, "Edited", user);
    const reader = readTodoWindow("open", 600, new AbortController().signal, async query => store.page(list.id, query, user));
    let page = await reader.loadMore();
    while (page && page.nextOffset !== null) {
      const offset = page.nextOffset;
      page = await reader.loadMore();
      if (page?.nextOffset != null) expect(page.nextOffset).toBeGreaterThan(offset);
    }
    expect(page?.todos.map(task => task.id)).toEqual(expected);
  } finally { db.close(); }
});

it("reports a failed refresh once without resuming from a previously displayed page", async () => {
  const failure = new Error("Could not read the list");
  const reader = readTodoWindow("open", 600, new AbortController().signal, async () => { throw failure; });
  const next = reader.loadMore();
  await expect(reader.first).rejects.toBe(failure);
  await expect(next).resolves.toBeUndefined();
});

it("drops a continuation when its filter is replaced before the refresh settles", async () => {
  const controller = new AbortController();
  const offsets: number[] = [];
  const reader = readTodoWindow("all", 600, controller.signal, async query => {
    offsets.push(query.offset);
    return { todos: [], total: 701, nextOffset: 500 };
  });
  const next = reader.loadMore();
  controller.abort();
  await next;
  expect(offsets).toEqual([0]);
});
