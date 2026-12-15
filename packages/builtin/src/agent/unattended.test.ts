import { describe, expect, it } from "vitest";
import type { AgentSkill } from "@asterism-app/sdk/runtime";
import { isPersonalSkill, unattendedResourcePolicy, unattendedToolPolicy } from "./unattended.ts";

const kind = "asterism.builtin/directory";

describe("Unattended request policy", () => {
  it("narrows resource calls to the opted-in kind, keeps the configuration's lists, and allows none when the kind is not configured", () => {
    expect(unattendedResourcePolicy({ resources: null, excludeResources: null }, kind)).toEqual({ allow: [kind], exclude: undefined });
    expect(unattendedResourcePolicy({ resources: [kind, "other/kind"], excludeResources: null }, kind)).toEqual({ allow: [kind], exclude: undefined });
    expect(unattendedResourcePolicy({ resources: ["other/kind"], excludeResources: null }, kind)).toEqual({ allow: [], exclude: undefined });
    expect(unattendedResourcePolicy({ resources: null, excludeResources: ["other/kind"] }, kind)).toEqual({ allow: [kind], exclude: ["other/kind"] });
  });

  it("excludes every declared tool outside the resource primitives instead of trusting a top-level tool list", () => {
    const declared = ["resource_list", "resource_inspect", "resource_call", "resource_call_text", "resource_script", "inspect_path", "skill_read", "resource_create"];
    expect(unattendedToolPolicy(declared.map(name => ({ name })))).toEqual({ exclude: ["inspect_path", "skill_read", "resource_create"] });
    expect(unattendedToolPolicy([])).toEqual({ exclude: [] });
  });

  it("treats only user-directory skill sources as personal", () => {
    const skill = (source: AgentSkill["source"]): AgentSkill => ({ name: "skill", description: "Skill", source, enabled: true });
    expect(isPersonalSkill(skill({ id: "/user", plugin: null }))).toBe(true);
    expect(isPersonalSkill(skill({ id: "example.skills", plugin: "example.skills" }))).toBe(false);
    expect(isPersonalSkill(skill({ id: "/project/.agents/skills", plugin: null, resource: { sessionId: "s", id: "d", kind } }))).toBe(false);
  });
});
