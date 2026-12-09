export interface HomeAssemblyPreferences {
  recentDirectories: string[];
  creations: string[];
}

const storageKey = "asterism.builtin.home-assembly";
const maxRecentDirectories = 8;
const maxCreations = 32;

export function directoryBaseName(path: string): string {
  const trimmed = path.replace(/[\\/]+$/u, "");
  return trimmed.split(/[\\/]/u).pop() || path;
}

function uniqueTrimmed(values: unknown, limit: number): string[] {
  if (!Array.isArray(values)) return [];
  const seen = new Set<string>();
  const next: string[] = [];
  for (const item of values) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    next.push(trimmed);
    if (next.length >= limit) break;
  }
  return next;
}

export function readHomeAssemblyPreferences(): HomeAssemblyPreferences {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return { recentDirectories: [], creations: [] };
    const parsed = JSON.parse(raw) as Partial<HomeAssemblyPreferences>;
    return {
      recentDirectories: uniqueTrimmed(parsed.recentDirectories, maxRecentDirectories),
      creations: uniqueTrimmed(parsed.creations, maxCreations),
    };
  } catch {
    return { recentDirectories: [], creations: [] };
  }
}

export function writeHomeAssemblyPreferences(preferences: HomeAssemblyPreferences): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify({
      recentDirectories: uniqueTrimmed(preferences.recentDirectories, maxRecentDirectories),
      creations: uniqueTrimmed(preferences.creations, maxCreations),
    }));
  } catch {
    // Incidental UI preferences remain best-effort when storage is unavailable.
  }
}

export function rememberDirectories(recent: readonly string[], added: readonly string[]): string[] {
  return uniqueTrimmed([...added, ...recent], maxRecentDirectories);
}

export function toggleCreation(selected: readonly string[], id: string): string[] {
  const trimmed = id.trim();
  if (!trimmed) return [...selected];
  return selected.includes(trimmed)
    ? selected.filter(item => item !== trimmed)
    : uniqueTrimmed([...selected, trimmed], maxCreations);
}
