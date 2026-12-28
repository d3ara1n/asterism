import { useEffect, useState } from "react";
import type { PackageStats } from "@asterism-app/runtime/shared/marketplace";
import { runtime } from "../../runtime";

// Each visible package can need two independent npm reads. Coalesce cards and detail
// islands, and drop work still in the queue when the last view scrolls away.
const cache = new Map<string, { value: PackageStats; expires: number }>();
const waiting = new Map<string, Set<(stats: PackageStats) => void>>();
const running = new Set<string>();

function pump() {
  for (const [name, listeners] of waiting) {
    if (running.size >= 3) break;
    if (running.has(name)) continue;
    running.add(name);
    void runtime.marketplace({ type: "stats", name }).then(result => {
      if (!result.ok || result.kind !== "stats") return;
      const { stats } = result;
      if (stats.latest === null && stats.weekly === null) return;
      cache.set(name, { value: stats, expires: Date.now() + 6 * 3_600_000 });
      for (const update of listeners) update(stats);
    }).finally(() => {
      waiting.delete(name);
      running.delete(name);
      pump();
    });
  }
}

export function usePackageStats(name: string, visible: boolean) {
  const [stats, setStats] = useState(() => cache.get(name)?.value);
  useEffect(() => {
    if (!visible) return;
    const saved = cache.get(name);
    if (saved) {
      setStats(saved.value);
      if (saved.expires > Date.now()) return;
    }
    const listeners = waiting.get(name) ?? new Set();
    waiting.set(name, listeners);
    listeners.add(setStats);
    pump();
    return () => {
      listeners.delete(setStats);
      if (!listeners.size && !running.has(name)) waiting.delete(name);
    };
  }, [name, visible]);
  return stats;
}
