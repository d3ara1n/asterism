import type { AgentCatalog, AgentSkillSource } from "@asterism-app/sdk/runtime";
import type { RunGroup } from "../lifecycle.ts";

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}

/** Expose copied catalog values and scoped skill reads without applying a paradigm's selection policy. */
export function bindAgentCatalog(catalog: AgentCatalog, sessionRuns: RunGroup, checkAvailable: () => void): AgentCatalog {
  const outside = { affectsHistory: false } as const;
  let lastRaw: readonly AgentSkillSource[] | undefined;
  let lastCopy: readonly AgentSkillSource[] | undefined;
  const cached = (raw: readonly AgentSkillSource[]) => {
    if (raw !== lastRaw) {
      lastRaw = raw;
      lastCopy = deepFreeze(structuredClone(raw));
    }
    return lastCopy!;
  };
  return {
    skills() { checkAvailable(); return cached(catalog.skills()); },
    forResources(resources, signal) {
      checkAvailable();
      const copied = structuredClone(resources);
      return sessionRuns.start(async scope => structuredClone(await catalog.forResources(copied, scope)), { ...outside, signal }).done;
    },
    instructions() { checkAvailable(); return structuredClone(catalog.instructions()); },
    refresh(signal) {
      checkAvailable();
      return sessionRuns.start(async scope => cached(await catalog.refresh(scope)), { ...outside, signal }).done;
    },
    read(skill, path, signal) {
      checkAvailable();
      return sessionRuns.start(scope => catalog.read(skill, path, scope), { ...outside, signal }).done;
    },
    parseSkillMetadata(text) { checkAvailable(); return catalog.parseSkillMetadata(text); },
    skillDocumentBody(text) { checkAvailable(); return catalog.skillDocumentBody(text); },
    directoryProvider(directory) {
      checkAvailable();
      const inner = catalog.directoryProvider(directory);
      return {
        list(signal) { checkAvailable(); return inner.list(signal); },
        read(skill, path, signal) { checkAvailable(); return inner.read(skill, path, signal); },
      };
    },
  };
}
