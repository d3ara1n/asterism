export interface HomeAssemblyPreferences {
  recentDirectories: string[];
}

export interface HomeAssemblyDraftState {
  readonly directories: readonly string[];
  readonly creations: readonly string[];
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
    if (!raw) return { recentDirectories: [] };
    const parsed = JSON.parse(raw) as Partial<HomeAssemblyPreferences>;
    return {
      recentDirectories: uniqueTrimmed(parsed.recentDirectories, maxRecentDirectories),
    };
  } catch {
    return { recentDirectories: [] };
  }
}

export function writeHomeAssemblyPreferences(preferences: HomeAssemblyPreferences): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify({
      recentDirectories: uniqueTrimmed(preferences.recentDirectories, maxRecentDirectories),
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

/** Selected folders and resources belong to the Home entry draft, independently of Home mounting, and clear once a session starts. */
export function createHomeAssemblyDraft() {
  let state: HomeAssemblyDraftState = { directories: [], creations: [] };
  const listeners = new Set<() => void>();
  const update = (next: HomeAssemblyDraftState) => {
    state = next;
    for (const listener of listeners) listener();
  };
  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    addDirectories(paths: readonly string[]) {
      const next = [...state.directories];
      for (const path of paths) if (path && !next.includes(path)) next.push(path);
      if (next.length !== state.directories.length) update({ ...state, directories: next });
    },
    toggleDirectory(path: string) {
      if (!path) return;
      const directories = state.directories.includes(path)
        ? state.directories.filter(item => item !== path)
        : [...state.directories, path];
      update({ ...state, directories });
    },
    removeDirectory(path: string) {
      if (!state.directories.includes(path)) return;
      update({ ...state, directories: state.directories.filter(item => item !== path) });
    },
    toggleCreation(id: string) {
      const creations = toggleCreation(state.creations, id);
      if (creations.length === state.creations.length && creations.every((item, i) => item === state.creations[i])) return;
      update({ ...state, creations });
    },
    clear() {
      if (!state.directories.length && !state.creations.length) return;
      update({ directories: [], creations: [] });
    },
  };
}
export type HomeAssemblyDraft = ReturnType<typeof createHomeAssemblyDraft>;
