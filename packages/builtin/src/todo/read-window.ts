import type { z } from "zod";
import type { Todo, TodoPage, todoPageResultSchema } from "./model.ts";

export type TodoFilterKey = "open" | "done" | "all";
const statuses: Record<TodoFilterKey, Todo["status"][] | undefined> = { open: ["pending", "in_progress"], done: ["done"], all: undefined };
const pageSize = 100, maxRefresh = 500;
type Page = z.infer<typeof todoPageResultSchema>;

/** A refresh can replace a longer visible list with a shorter prefix. Only that prefix owns the next offset. */
export function readTodoWindow(filter: TodoFilterKey, loaded: number, signal: AbortSignal, read: (query: TodoPage) => Promise<Page>) {
  const status = statuses[filter];
  const query = (offset: number, limit: number) => read({ offset, limit, ...(status ? { status } : {}) });
  const first = query(0, Math.min(maxRefresh, Math.max(pageSize, loaded)));
  let current: Page | undefined;

  async function loadMore() {
    // The refresh reports its own failure. A waiting scroll has no continuation in that case.
    const prefix = current ?? await first.catch(() => undefined);
    if (signal.aborted || !prefix || prefix.nextOffset === null) return;
    const page = await query(prefix.nextOffset, pageSize);
    if (signal.aborted) return;
    // Concurrent list changes can shift offsets, so a row may arrive twice.
    const seen = new Set(prefix.todos.map(todo => todo.id));
    current = { ...page, todos: [...prefix.todos, ...page.todos.filter(todo => !seen.has(todo.id))] };
    return current;
  }

  return { first, loadMore };
}
