import { describe, expect, it } from "vitest";
import type { AgentCatalog, AgentSkillSource } from "@asterism-app/sdk/runtime";
import { effectiveSkills, SkillCatalog } from "./catalog.ts";

function source(plugin: string | null, names: string[], id = plugin ?? "/user"): AgentSkillSource {
  const identity = { id, plugin, directory: `/${id}` };
  return { ...identity, issues: [], skills: names.map(name => ({ name, description: `${id} ${name}`, directory: `/${id}/${name}`, source: identity })) };
}

describe("builtin skill preparation", () => {
  it("selects user above plugin above builtin and orders plugin conflicts deterministically", () => {
    const sources = [source(null, ["shared"]), source("z.plugin", ["shared", "plugin"]), source("asterism.builtin", ["shared", "plugin", "default"]), source("a.plugin", ["plugin"])];
    expect(effectiveSkills(sources).map(skill => [skill.name, skill.source.plugin])).toEqual([
      ["default", "asterism.builtin"], ["plugin", "z.plugin"], ["shared", null],
    ]);
    expect(effectiveSkills([...sources].reverse())).toEqual(effectiveSkills(sources));
  });

  it("caches one flattened catalog per host snapshot and reads manual-only skills without blocking", async () => {
    const identity = { id: "/user", plugin: null, directory: "/user" };
    let snapshot: AgentSkillSource[] = [{
      ...identity, issues: [], skills: [
        { name: "manual", description: "Manual skill", directory: "/user/manual", source: identity, "disable-model-invocation": true },
      ],
    }];
    const host: AgentCatalog = {
      skills: () => snapshot,
      instructions: () => [],
      refresh: () => {
        snapshot = [{
          ...identity, issues: [], skills: [
            { name: "manual", description: "Manual skill", directory: "/user/manual", source: identity, "disable-model-invocation": true },
            { name: "visible", description: "Visible skill", directory: "/user/visible", source: identity },
          ],
        }];
        return snapshot;
      },
      read: async (skill, path) => `${skill.name}:${path}`,
    };
    const catalog = new SkillCatalog(host);
    const first = catalog.skills();
    expect(catalog.skills()).toBe(first);
    const read = await catalog.read({ name: "manual", path: "SKILL.md", offset: 1, limit: 100 }, new AbortController().signal);
    expect(read.rows.map(row => row.content)).toEqual(["manual:SKILL.md"]);
    catalog.refresh(new AbortController().signal);
    const second = catalog.skills();
    expect(second).not.toBe(first);
    expect(second.map(skill => skill.name)).toEqual(["manual", "visible"]);
    expect(catalog.skills()).toBe(second);
  });
});
