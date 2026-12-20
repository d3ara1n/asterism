import { describe, expect, it } from "vitest";
import { agentUrl, modelUrl, parseAgentUrl, parseModelUrl, parseResourceUrl, parseSessionUrl, parseSkillUrl, resourceUrl, sessionUrl, skillUrl } from "./reference-urls.ts";

describe("Resource URLs", () => {
  it("encodes each location segment and keeps `/` as the separator", () => {
    expect(resourceUrl("Project-A", "docs/design notes.md")).toBe("resource:Project-A/docs/design%20notes.md");
    expect(parseResourceUrl("resource:Project-A/docs/design%20notes.md"))
      .toEqual({ resourceId: "Project-A", location: "docs/design notes.md" });
  });

  it("round-trips literal percent signs in a location", () => {
    expect(resourceUrl("Dir-A", "reports/a%20file.md")).toBe("resource:Dir-A/reports/a%2520file.md");
    expect(parseResourceUrl("resource:Dir-A/reports/a%2520file.md")).toEqual({ resourceId: "Dir-A", location: "reports/a%20file.md" });
  });

  it("separates navigation from the path without treating an encoded hash as a delimiter", () => {
    expect(resourceUrl("dir", "src/main.ts#17", "14-34")).toBe("resource:dir/src/main.ts%2317#14-34");
    expect(parseResourceUrl("resource:dir/src/main.ts%2317#14-34"))
      .toEqual({ resourceId: "dir", location: "src/main.ts#17", fragment: "14-34" });
    expect(parseResourceUrl("resource:dir/src/main.ts%2317"))
      .toEqual({ resourceId: "dir", location: "src/main.ts#17" });
  });

  it("keeps the resource location when the fragment has a malformed escape", () => {
    expect(parseResourceUrl("resource:dir/readme.md#%ZZ")).toEqual({ resourceId: "dir", location: "readme.md" });
  });

  it("keeps case, punctuation and an empty resource-defined location", () => {
    expect(parseResourceUrl("resource:AbC%2F%3F%25/")).toEqual({ resourceId: "AbC/?%", location: "" });
  });

  it("rejects malformed addresses", () => {
    for (const value of ["resource:abc", "resource://abc/path", "resource:abc/%XX", "file:///etc/passwd", "skill:abc"])
      expect(parseResourceUrl(value)).toBeNull();
  });
});

describe("Session URLs", () => {
  it("preserves a case-sensitive opaque ID as a single Markdown-safe segment", () => {
    expect(sessionUrl("Ab(1)/%20")).toBe("session:Ab%281%29%2F%2520");
    expect(parseSessionUrl("session:Ab%281%29%2F%2520")).toEqual({ sessionId: "Ab(1)/%20" });
  });

  it("rejects empty, malformed and sub-session destinations", () => {
    for (const href of ["session:", "session:%XX", "session:a/b", "session:a#record", "session:a?q", "session:a b"])
      expect(parseSessionUrl(href)).toBeNull();
  });
});

describe("Skill URLs", () => {
  it("addresses SKILL.md by name and other files by package-relative path", () => {
    expect(skillUrl("pricing")).toBe("skill:pricing");
    expect(parseSkillUrl("skill:pricing")).toEqual({ name: "pricing", path: undefined });
    expect(skillUrl("a b", "refs/x y.md")).toBe("skill:a%20b/refs/x%20y.md");
    expect(parseSkillUrl("skill:a%20b/refs/x%20y.md")).toEqual({ name: "a b", path: "refs/x y.md" });
  });

  it("rejects malformed addresses", () => {
    for (const value of ["resource:abc/path", "file:///etc/passwd", "", "skill:", "skill:/path", "skill:a/%XX"])
      expect(parseSkillUrl(value)).toBeNull();
  });
});

describe("Model URLs", () => {
  it("keeps nested model IDs after the first provider separator", () => {
    expect(parseModelUrl("model:relay/vendor/model-v1")).toEqual({ provider: "relay", model: "vendor/model-v1" });
  });

  it("encodes individual segments and decodes reserved punctuation only once", () => {
    expect(modelUrl("relay/vendor/a b#v1%20")).toBe("model:relay/vendor/a%20b%23v1%2520");
    expect(parseModelUrl("model:relay/vendor/a%20b%23v1%2520")).toEqual({ provider: "relay", model: "vendor/a b#v1%20" });
  });

  it("rejects missing identity parts, malformed escapes, and unencoded URL delimiters", () => {
    for (const value of ["model:", "model:relay", "model:/m", "model:relay/", "model://relay/m", "model:relay/m%XX",
      "model:relay/m#section", "model:relay/m?q=1", "model:relay/a b", "skill:relay/m"]) {
      expect(parseModelUrl(value)).toBeNull();
    }
  });
});

describe("Agent URLs", () => {
  it("encodes spaces, parentheses, and reserved characters and round-trips titles", () => {
    expect(agentUrl("Code Reviewer (v2)")).toBe("agent:Code%20Reviewer%20%28v2%29");
    expect(parseAgentUrl("agent:Code%20Reviewer%20%28v2%29")).toEqual({ name: "Code Reviewer (v2)" });
    expect(agentUrl("代码审查 / QA#1%20")).toBe("agent:%E4%BB%A3%E7%A0%81%E5%AE%A1%E6%9F%A5%20%2F%20QA%231%2520");
    expect(parseAgentUrl(agentUrl("代码审查 / QA#1%20"))).toEqual({ name: "代码审查 / QA#1%20" });
  });

  it("rejects empty names, unencoded delimiters, spaces, and malformed escapes", () => {
    for (const value of ["agent:", "agent:a/b", "agent:a#b", "agent:a?b", "agent:Code Reviewer", "agent:%XX", "skill:Alice"]) {
      expect(parseAgentUrl(value)).toBeNull();
    }
  });
});
