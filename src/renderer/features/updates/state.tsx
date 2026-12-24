import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { UpdateState } from "@asterism-app/runtime/shared/updates";
import type { UpdateEdition } from "@asterism-app/runtime/shared/whats-new";
import { host } from "../../host";

type Operation = "check" | "set" | "install";
type Failure = { kind: "load" | "action"; detail: string };

function useUpdateService() {
  const [state, setState] = useState<UpdateState | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [pending, setPending] = useState<ReadonlySet<Operation>>(new Set());
  const [detailsOpen, setDetailsOpen] = useState(false);
  const returnFocus = useRef<HTMLElement | null>(null);
  const indicator = useRef<HTMLButtonElement | null>(null);
  const [edition, setEdition] = useState<UpdateEdition | null>();
  const version = state?.availableVersion;
  useEffect(() => {
    setEdition(undefined);
    if (!version) return;
    let active = true;
    void host.updates.edition().then(value => {
      if (active) setEdition(value?.asset.version === version ? value : null);
    }).catch(error => {
      console.warn("Could not read What's New.", error);
      if (active) setEdition(null);
    });
    return () => { active = false; };
  }, [version]);
  const inFlight = useRef(new Set<Operation>());

  useEffect(() => {
    let active = true;
    const accept = (value: UpdateState) => {
      if (!active) return;
      setState(value);
      setFailure(current => current?.kind === "load" ? null : current);
    };
    const stop = host.updates.onChanged(accept);
    void host.updates.get().then(accept).catch(error => {
      if (active) setFailure({ kind: "load", detail: String(error) });
    });
    return () => { active = false; stop(); };
  }, []);

  async function perform(operation: Operation, action: () => Promise<UpdateState | void>) {
    if (inFlight.current.has(operation)) return;
    inFlight.current.add(operation);
    setPending(new Set(inFlight.current));
    setFailure(null);
    try {
      const value = await action();
      if (value) setState(value);
    } catch (error) {
      setFailure({ kind: "action", detail: error instanceof Error ? error.message : String(error) });
    } finally {
      inFlight.current.delete(operation);
      setPending(new Set(inFlight.current));
    }
  }

  return {
    state, failure, edition, detailsOpen, setDetailsOpen, returnFocus, indicator,
    showDetails: (origin?: HTMLElement) => {
      returnFocus.current = origin ?? indicator.current;
      setDetailsOpen(true);
    },
    checking: pending.has("check") || state?.status === "checking" || state?.status === "downloading",
    saving: pending.has("set"),
    installing: pending.has("install") || state?.status === "restarting",
    check: () => perform("check", () => host.updates.check()),
    set: (value: boolean) => perform("set", () => host.updates.set(value)),
    install: () => perform("install", () => host.updates.install()),
  };
}

const UpdatesContext = createContext<ReturnType<typeof useUpdateService> | null>(null);

/** The titlebar and settings page share one read and subscription; the main process owns update state. */
export function UpdatesProvider({ children }: { children: ReactNode }) {
  const updates = useUpdateService();
  return <UpdatesContext.Provider value={updates}>{children}</UpdatesContext.Provider>;
}

export function useUpdates() {
  const updates = useContext(UpdatesContext);
  if (!updates) throw new Error("UpdatesProvider is required.");
  return updates;
}
