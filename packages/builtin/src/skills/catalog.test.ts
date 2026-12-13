import { describe, expect, it } from "vitest";
import type { AgentCatalog, AgentSkillSource, ResourceRef } from "@asterism-app/sdk/runtime";
import { effectiveSkills, SkillCatalog } from "./catalog.ts";

function source(plugin: string | null, names: string[], id = plugin ?? "/user", resource?: ResourceRef): AgentSkillSource {
  const identity = { id, plugin, directory: `/${id}`, ...(resource ? { resource } : {}) };
  return { ...identity, issues: [], skills: names.map(name => ({ name, description: `${id} ${name}`, directory: `/${id}/${name}`, source: identity, enabled: true })) };
}

describe("builtin skill preparation", () => {
  it("selects linked resource above user above plugin above builtin and orders conflicts deterministically", () => {
    const dirA: ResourceRef = { sessionId: "s1", id: "dir-a", kind: "asterism.builtin/directory" };
    const dirB: ResourceRef = { sessionId: "s1", id: "dir-b", kind: "asterism.builtin/directory" };
    const sources = [
      source(null, ["shared", "user"], "/user"),
      source("z.plugin", ["shared", "plugin"]),
      source("asterism.builtin", ["shared", "plugin", "default"]),
      source("a.plugin", ["plugin"]),
      source(null, ["shared", "project"], "/project-a/.agents/skills", dirA),
      source(null, ["project"], "/project-b/.agents/skills", dirB),
    ];
    expect(effectiveSkills(sources).map(skill => [skill.name, skill.source.resource?.id ?? skill.source.plugin])).toEqual([
      ["default", "asterism.builtin"], ["plugin", "z.plugin"], ["project", "dir-b"], ["shared", "dir-a"], ["user", null],
    ]);
    expect(effectiveSkills([...sources].reverse())).toEqual(effectiveSkills(sources));
  });

  it("caches one flattened catalog per host snapshot, merges resource skills, and reads manual-only skills without blocking", async () => {
    const identity = { id: "/user", plugin: null, directory: "/user" };
    const dirRef: ResourceRef = { sessionId: "s1", id: "dir-1", kind: "asterism.builtin/directory" };
    const dirSource = { id: "/project/.agents/skills", plugin: null, directory: "/project/.agents/skills", resource: dirRef };
    const virtualSource = { id: "example.virtual:mem", plugin: "example.virtual" };
    let snapshot: AgentSkillSource[] = [{
      ...identity, issues: [], skills: [
        { name: "manual", description: "Manual skill", directory: "/user/manual", source: identity, enabled: true, "disable-model-invocation": true },
      ],
    }, {
      ...virtualSource, issues: [], skills: [
        { name: "virtual", description: "In-memory skill", source: virtualSource, enabled: true },
      ],
    }];
    const host: AgentCatalog = {
      skills: () => snapshot,
      forResources: async refs => refs.some(ref => ref.id === dirRef.id) ? [{
        ...dirSource, issues: [], skills: [
          { name: "manual", description: "Project override", directory: "/project/.agents/skills/manual", source: dirSource, enabled: true, "disable-model-invocation": true },
          { name: "project", description: "Project skill", directory: "/project/.agents/skills/project", source: dirSource, enabled: true },
        ],
      }] : [],
      instructions: () => [],
      refresh: async () => {
        snapshot = [{
          ...identity, issues: [], skills: [
            { name: "manual", description: "Manual skill", directory: "/user/manual", source: identity, enabled: true, "disable-model-invocation": true },
            { name: "visible", description: "Visible skill", directory: "/user/visible", source: identity, enabled: true },
          ],
        }];
        return snapshot;
      },
      read: async (skill, path) => `${skill.directory ?? skill.source.id}:${path}`,
      parseSkillMetadata: () => ({ name: "", description: "" }),
      skillDocumentBody: text => text,
      directoryProvider: () => ({ list: () => ({ skills: [] }), read: () => "" }),
    };
    const catalog = new SkillCatalog(host);
    const first = catalog.skills();
    expect(catalog.skills()).toBe(first);
    const read = await catalog.read({ name: "manual", path: "SKILL.md", offset: 1, limit: 100 }, new AbortController().signal);
    expect(read.directory).toBe("/user/manual");
    expect(read.rows.map(row => row.content)).toEqual(["/user/manual:SKILL.md"]);
    const virtualRead = await catalog.read({ name: "virtual", path: "SKILL.md", offset: 1, limit: 100 }, new AbortController().signal);
    expect(virtualRead.directory).toBeUndefined();
    expect(virtualRead.rows.map(row => row.content)).toEqual(["example.virtual:mem:SKILL.md"]);
    const scopedRead = await catalog.read({ name: "manual", path: "SKILL.md", offset: 1, limit: 100 }, new AbortController().signal, undefined, [dirRef]);
    expect(scopedRead.rows.map(row => row.content)).toEqual(["/project/.agents/skills/manual:SKILL.md"]);
    expect((await catalog.skillsFor([dirRef])).map(skill => skill.name)).toEqual(["manual", "project", "virtual"]);
    await catalog.refresh(new AbortController().signal);
    const second = catalog.skills();
    expect(second).not.toBe(first);
    expect(second.map(skill => skill.name)).toEqual(["manual", "visible"]);
    expect(catalog.skills()).toBe(second);
  });

  it("replaces lower-priority skills whole before filtering disabled winners", async () => {
    const dirRef: ResourceRef = { sessionId: "s1", id: "dir-1", kind: "asterism.builtin/directory" };
    const builtinSource = { id: "asterism.builtin:skills", plugin: "asterism.builtin" };
    const pluginSource = { id: "example.plugin:skills", plugin: "example.plugin" };
    const userSource = { id: "/user", plugin: null, directory: "/user" };
    const resourceSource = { id: "/project/.agents/skills", plugin: null, directory: "/project/.agents/skills", resource: dirRef };
    let globalSources: AgentSkillSource[] = [
      {
        ...builtinSource, issues: [], skills: [
          { name: "shadowed-disabled", description: "Builtin enabled", source: builtinSource, enabled: true },
          { name: "only-builtin", description: "Builtin disabled", source: builtinSource, enabled: false },
          { name: "resource-override", description: "Builtin disabled", source: builtinSource, enabled: false },
        ],
      },
      {
        ...pluginSource, issues: [], skills: [
          { name: "plugin-active", description: "Plugin enabled", source: pluginSource, enabled: true },
        ],
      },
      {
        ...userSource, issues: [], skills: [
          { name: "shadowed-disabled", description: "User disabled", directory: "/user/shadowed-disabled", source: userSource, enabled: false },
        ],
      },
    ];
    const resourceSources: AgentSkillSource[] = [{
      ...resourceSource, issues: [], skills: [
        // Linked resource skills are always enabled: true and replace disabled global copies whole.
        { name: "resource-override", description: "Project override", directory: "/project/.agents/skills/resource-override", source: resourceSource, enabled: true },
      ],
    }];

    // Without resource override: user disabled copy shadows builtin enabled copy without falling back to builtin.
    expect(effectiveSkills(globalSources).map(skill => skill.name)).toEqual(["plugin-active"]);
    // With resource override: linked resource replaces disabled global copy whole and becomes active.
    expect(effectiveSkills([...globalSources, ...resourceSources]).map(skill => [skill.name, skill.source.resource?.id ?? skill.source.plugin])).toEqual([
      ["plugin-active", "example.plugin"],
      ["resource-override", "dir-1"],
    ]);

    const host: AgentCatalog = {
      skills: () => globalSources,
      forResources: async refs => refs.some(ref => ref.id === dirRef.id) ? resourceSources : [],
      instructions: () => [],
      refresh: async () => globalSources,
      read: async skill => `body:${skill.name}`,
      parseSkillMetadata: () => ({ name: "", description: "" }),
      skillDocumentBody: text => text,
      directoryProvider: () => ({ list: () => ({ skills: [] }), read: () => "" }),
    };
    const catalog = new SkillCatalog(host);
    await expect(catalog.read({ name: "only-builtin", path: "SKILL.md", offset: 1, limit: 10 }, new AbortController().signal))
      .rejects.toMatchObject({ reason: "skill_not_found" });
    await expect(catalog.read({ name: "shadowed-disabled", path: "SKILL.md", offset: 1, limit: 10 }, new AbortController().signal))
      .rejects.toMatchObject({ reason: "skill_not_found" });
    const viaResource = await catalog.read({ name: "resource-override", path: "SKILL.md", offset: 1, limit: 10 }, new AbortController().signal, undefined, [dirRef]);
    expect(viaResource.rows.map(row => row.content)).toEqual(["body:resource-override"]);

    // Re-enabling updates host snapshot identity and immediately exposes the skill.
    globalSources = globalSources.map(group => group.id === builtinSource.id
      ? { ...group, skills: group.skills.map(skill => skill.name === "only-builtin" ? { ...skill, enabled: true } : skill) }
      : group);
    expect(catalog.skills().map(skill => skill.name)).toEqual(["only-builtin", "plugin-active"]);
  });
});
