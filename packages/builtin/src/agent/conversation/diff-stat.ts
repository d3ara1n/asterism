export const diffStatSize = 5;

/**
 * Filled blocks of a fixed-width change bar: one block per line while the total fits, otherwise proportional and full.
 * A side with any lines keeps at least one block, so a small deletion stays visible beside a large addition.
 */
export function diffStatBlocks(added: number, removed: number, size = diffStatSize): { added: number; removed: number } {
  const total = added + removed;
  if (total === 0) return { added: 0, removed: 0 };
  const scale = Math.min(1, size / total);
  let a = Math.max(added > 0 ? 1 : 0, Math.round(added * scale));
  let r = Math.max(removed > 0 ? 1 : 0, Math.round(removed * scale));
  // Rounding both sides up can exceed the bar; trim the larger side, removals on a tie.
  while (a + r > size) {
    if (a > r) a--;
    else r--;
  }
  return { added: a, removed: r };
}
