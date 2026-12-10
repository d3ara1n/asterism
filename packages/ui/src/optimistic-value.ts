import { useCallback, useOptimistic, useRef, useTransition } from "react";

/**
 * Serializes immediate value writes so later choices win without dropping rapid updates.
 * While one commit is in flight, newer values coalesce into a single pending slot that runs next.
 */
export function createLatestValueQueue<T>(commit: (value: T) => Promise<unknown>) {
  let running: Promise<void> | null = null;
  let queued: { value: T } | null = null;

  const drain = async (onFinish: () => void) => {
    try {
      while (queued) {
        const next = queued;
        queued = null;
        try {
          await commit(next.value);
        } catch {
          // Callers report failures inside commit; swallow here so newer queued writes still run
          // and React's transition settles cleanly to roll back to the server value.
        }
      }
    } finally {
      onFinish();
    }
  };

  return {
    enqueue(value: T): Promise<void> {
      queued = { value };
      if (!running) {
        let finished = false;
        const task = drain(() => {
          finished = true;
          running = null;
        });
        if (!finished) running = task;
        return task;
      }
      return running;
    },
  };
}

/**
 * Optimistic value helper for immediate settings controls (Switch, Select, segmented ToggleGroup).
 * Displays the chosen value immediately via React 19 useOptimistic without disabling the control,
 * serializes rapid toggles with latest-wins semantics, and rolls back automatically on failure.
 */
export function useOptimisticValue<T>(value: T, commit: (next: T) => Promise<unknown>): readonly [T, (next: T) => void, boolean] {
  const [optimistic, setOptimistic] = useOptimistic(value);
  const [pending, startTransition] = useTransition();
  const commitRef = useRef(commit);
  commitRef.current = commit;
  const queueRef = useRef<ReturnType<typeof createLatestValueQueue<T>> | null>(null);
  if (!queueRef.current) {
    queueRef.current = createLatestValueQueue<T>(next => commitRef.current(next));
  }

  const update = useCallback((next: T) => {
    startTransition(async () => {
      setOptimistic(next);
      await queueRef.current!.enqueue(next);
    });
  }, [setOptimistic]);

  return [optimistic, update, pending] as const;
}
