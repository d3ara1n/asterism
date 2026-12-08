export type HomeToolKey = "web" | "terminal" | "mcp" | "subagents";

export interface HomeAssemblyPreferences {
  recentDirectories: string[];
  tools: Record<HomeToolKey, boolean>;
}

const storageKey = "asterism.builtin.home-assembly";
const maxRecentDirectories = 8;

const defaultTools: Record<HomeToolKey, boolean> = {
  web: false,
  terminal: false,
  mcp: false,
  subagents: false,
};

export function directoryBaseName(path: string): string {
  const trimmed = path.replace(/[\\/]+$/u, "");
  return trimmed.split(/[\\/]/u).pop() || path;
}

export function readHomeAssemblyPreferences(): HomeAssemblyPreferences {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return { recentDirectories: [], tools: { ...defaultTools } };
    const parsed = JSON.parse(raw) as Partial<HomeAssemblyPreferences>;
    const recentDirectories = Array.isArray(parsed.recentDirectories)
      ? parsed.recentDirectories.filter((item): item is string => typeof item === "string" && item.trim().length > 0).slice(0, maxRecentDirectories)
      : [];
    const tools: Record<HomeToolKey, boolean> = {
      web: parsed.tools?.web === true,
      terminal: parsed.tools?.terminal === true,
      mcp: parsed.tools?.mcp === true,
      subagents: parsed.tools?.subagents === true,
    };
    return { recentDirectories, tools };
  } catch {
    return { recentDirectories: [], tools: { ...defaultTools } };
  }
}

export function writeHomeAssemblyPreferences(preferences: HomeAssemblyPreferences): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify({
      recentDirectories: preferences.recentDirectories.slice(0, maxRecentDirectories),
      tools: preferences.tools,
    }));
  } catch {
    // Incidental UI preferences remain best-effort when storage is unavailable.
  }
}

export function rememberDirectories(recent: readonly string[], added: readonly string[]): string[] {
  const merged = [...added, ...recent];
  const seen = new Set<string>();
  const next: string[] = [];
  for (const item of merged) {
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    next.push(trimmed);
    if (next.length >= maxRecentDirectories) break;
  }
  return next;
}
