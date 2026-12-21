import { useCallback, useMemo, useState } from "react";
import type { TimelineItem } from "./timeline";
import { groupConversationProcesses, visibleConversationProcesses } from "./conversation-process";
import type { TimelineViewState } from "./view-state";

/** A process can leave the resident window without losing its expansion choice. */
export function useConversationProcesses(items: readonly TimelineItem[], viewState: TimelineViewState, activeTail: boolean) {
  const grouped = useMemo(() => groupConversationProcesses(items, activeTail), [items, activeTail]);
  const [open, setOpen] = useState(() => viewState.openProcesses);
  const timeline = useMemo(() => visibleConversationProcesses(grouped, open), [grouped, open]);
  const toggle = useCallback((id: string) => {
    const next = new Set(open);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    viewState.openProcesses = next;
    setOpen(next);
  }, [open, viewState]);
  return { timeline, processOwners: grouped.owners, toggle };
}
