import { useCallback, useRef, useState } from "react";
import type { UiText } from "@asterism-app/sdk/contracts";
import { failureDisplay } from "./error-display";

/**
 * One settings entry owns pending and feedback. A receipt distinguishes successful void operations from failure or reentry.
 * Use run() for single-flight actions (forms, destructive operations) that ignore reentry while pending.
 * Use commit() for immediate optimistic controls (switches, selects) that serialize writes in order without dropping newer choices.
 */
export function useSettingsAction(fallback: UiText, report?: (message: UiText) => void) {
  const pending = useRef(false);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const reportRef = useRef(report);
  reportRef.current = report;
  const fallbackRef = useRef(fallback);
  fallbackRef.current = fallback;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<UiText | null>(null);

  const run = useCallback(async <T,>(work: () => Promise<T>): Promise<{ value: T } | null> => {
    if (pending.current) return null;
    pending.current = true;
    setBusy(true); setError(null);
    try { return { value: await work() }; }
    catch (failure) {
      const message = failureDisplay(failure, fallbackRef.current);
      if (reportRef.current) reportRef.current(message); else setError(message);
      return null;
    } finally { pending.current = false; setBusy(false); }
  }, []);

  const commit = useCallback(<T,>(work: () => Promise<T>): Promise<{ value: T } | null> => {
    const task = queue.current.then(async (): Promise<{ value: T } | null> => {
      setError(null);
      try { return { value: await work() }; }
      catch (failure) {
        const message = failureDisplay(failure, fallbackRef.current);
        if (reportRef.current) reportRef.current(message); else setError(message);
        return null;
      }
    });
    queue.current = task.catch(() => {});
    return task;
  }, []);

  return { run, commit, busy, error };
}
