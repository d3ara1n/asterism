export interface IslandLabelEntry {
  readonly id: string;
  readonly label: string;
  readonly description?: string;
}

export interface NavItemBox {
  readonly left: number;
  readonly width: number;
}

/**
 * Count how many island items lie outside the visible scroll viewport using unscaled layout boxes
 * (immune to CSS transforms such as FLIP layout animations or active drag translation).
 * When an overflow menu button is currently mounted, its reserved width is added back to the fit check
 * so the menu releases immediately once all items fit without it (no mount/unmount hysteresis).
 */
export function countHiddenIslands({ items, scrollLeft, clientWidth, overflowButtonWidth }: {
  readonly items: readonly NavItemBox[];
  readonly scrollLeft: number;
  readonly clientWidth: number;
  readonly overflowButtonWidth: number;
}): number {
  if (items.length <= 1 || clientWidth <= 0) return 0;
  let contentWidth = 0;
  for (const item of items) {
    const right = item.left + item.width;
    if (right > contentWidth) contentWidth = right;
  }
  if (contentWidth <= clientWidth + overflowButtonWidth + 1) return 0;
  const viewLeft = scrollLeft;
  const viewRight = scrollLeft + clientWidth;
  let hidden = 0;
  for (const item of items) {
    if (item.left < viewLeft - 1 || item.left + item.width > viewRight + 1) hidden++;
  }
  return hidden;
}

/**
 * Produce concise navigation labels for open islands. Unique labels stay as declared;
 * when multiple islands share a label and carry distinct path-like descriptions,
 * include the shortest distinguishing trailing path segments.
 */
export function islandDisplayLabels(entries: readonly IslandLabelEntry[]): Map<string, string> {
  const groups = new Map<string, IslandLabelEntry[]>();
  for (const entry of entries) {
    const list = groups.get(entry.label);
    if (list) list.push(entry);
    else groups.set(entry.label, [entry]);
  }

  const labels = new Map<string, string>();
  for (const [label, group] of groups) {
    if (group.length === 1) {
      labels.set(group[0]!.id, label);
      continue;
    }

    const segmentsById = new Map<string, string[]>();
    const pathEntries: IslandLabelEntry[] = [];
    for (const entry of group) {
      const normalized = entry.description?.replaceAll("\\", "/").replace(/\/+$/u, "");
      const segments = normalized ? normalized.split("/").filter(Boolean) : [];
      if (segments.length > 1) {
        segmentsById.set(entry.id, segments);
        pathEntries.push(entry);
      } else {
        labels.set(entry.id, label);
      }
    }

    if (pathEntries.length === 0) continue;

    // Identical paths (for example, a file and its diff) already differ by icon; keep the concise label
    // only when every colliding island points to that same path.
    const distinctPaths = new Set(pathEntries.map(entry => segmentsById.get(entry.id)!.join("/")));
    if (distinctPaths.size === 1 && pathEntries.length === group.length) {
      for (const entry of pathEntries) labels.set(entry.id, label);
      continue;
    }

    for (const entry of pathEntries) {
      const segments = segmentsById.get(entry.id)!;
      const full = segments.join("/");
      let chosen = full;
      for (let depth = 2; depth <= segments.length; depth++) {
        const candidate = segments.slice(-depth).join("/");
        const collides = pathEntries.some(other => {
          const otherSegments = segmentsById.get(other.id)!;
          return otherSegments.join("/") !== full && otherSegments.slice(-depth).join("/") === candidate;
        });
        if (!collides) {
          chosen = candidate;
          break;
        }
      }
      labels.set(entry.id, chosen);
    }
  }
  return labels;
}
