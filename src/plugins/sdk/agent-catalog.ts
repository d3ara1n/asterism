import type { AgentCatalog } from "@asterism-app/sdk/runtime";
import type { RunGroup } from "../lifecycle.ts";

/** Expose copied catalog values and scoped skill reads without applying a paradigm's selection policy. */
export function bindAgentCatalog(catalog: AgentCatalog, sessionRuns: RunGroup, checkAvailable: () => void): AgentCatalog {
  const outside = { affectsHistory: false } as const;
  return {
    skills() { checkAvailable(); return structuredClone(catalog.skills()); },
    forResources(resources, signal) {
      checkAvailable();
      const copied = structuredClone(resources);
      return sessionRuns.start(async scope => structuredClone(await catalog.forResources(copied, scope)), { ...outside, signal }).done;
    },
    instructions() { checkAvailable(); return structuredClone(catalog.instructions()); },
    refresh(signal) {
      checkAvailable();
      return sessionRuns.start(async scope => structuredClone(await catalog.refresh(scope)), { ...outside, signal }).done;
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
        read(name, path, signal) { checkAvailable(); return inner.read(name, path, signal); },
      };
    },
  };
}
