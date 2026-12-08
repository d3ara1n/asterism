export interface IslandLabelEntry {
  readonly id: string;
  readonly label: string;
  readonly description?: string;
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

    // Identical paths (for example, a file and its diff) already differ by icon; keep the concise label.
    const distinctPaths = new Set(pathEntries.map(entry => segmentsById.get(entry.id)!.join("/")));
    if (distinctPaths.size <= 1) {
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
