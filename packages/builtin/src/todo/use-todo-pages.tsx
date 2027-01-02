import { useEffect, useRef, useState } from "react";
import { useRendererCalls, useRendererResource } from "@asterism-app/sdk/renderer";
import type { UiText } from "@asterism-app/sdk/contracts";
import { ReadTodoPage } from "./contract";
import type { TodoSummary } from "./model";
import { readTodoWindow, type TodoFilterKey } from "./read-window";
import { todoFailure } from "./ui";

export type { TodoFilterKey };
type TodoPages = { filter: TodoFilterKey; todos: TodoSummary[] };

/**
 * Keep the previous rows visible during a refresh, but start empty on a filter change.
 * A scroll during refresh requests one continuation from the new window.
 */
export function useTodoPages(filter: TodoFilterKey, latest: number) {
  const calls = useRendererCalls(), { ref } = useRendererResource();
  const [pages, setPages] = useState<TodoPages | null>(null);
  const [error, setError] = useState<UiText | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const more = useRef<(() => void) | null>(null);
  const depth = useRef(0);
  useEffect(() => { depth.current = pages?.filter === filter ? pages.todos.length : 0; }, [pages, filter]);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoadingMore(false); setError(null);
    const reader = readTodoWindow(filter, depth.current, signal, query => calls.invoke(ReadTodoPage, query, { object: ref, signal }));
    const show = (page: Awaited<typeof reader.first> | undefined) => {
      if (signal.aborted || !page) return;
      setPages({ filter, todos: page.todos });
      setError(null);
      if (page.nextOffset === null) more.current = null;
    };
    const fail = (failure: unknown) => { if (!signal.aborted) setError(todoFailure(failure)); };
    void reader.first.then(show, failure => {
      if (signal.aborted) return;
      more.current = null;
      fail(failure);
    });
    let pending = false;
    more.current = () => {
      if (pending) return;
      pending = true;
      setLoadingMore(true);
      void reader.loadMore().then(show, fail).finally(() => {
        pending = false;
        if (!signal.aborted) setLoadingMore(false);
      });
    };
    return () => { more.current = null; controller.abort(); };
  }, [calls, ref, filter, latest]);
  return { pages: pages?.filter === filter ? pages : null, error, loadingMore, loadMore: () => more.current?.() };
}
