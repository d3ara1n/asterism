import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { AgentCatalogService, parseSkillMetadata, skillDocumentBody } from "./agent-catalog.ts";
import { packageAsset } from "./package-assets.ts";

const roots: string[] = [];
const signal = new AbortController().signal;
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
function setup() {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "asterism-skills-"))); roots.push(base);
  const source = join(base, "skills"); mkdirSync(source);
  return { base, source, catalog: new AgentCatalogService([source]) };
}
function skill(source: string, directory: string, name = directory, description = "A useful skill") {
  const root = join(source, directory); mkdirSync(root, { recursive: true });
  writeFileSync(join(root, "SKILL.md"), `---\nname: ${name}\ndescription: ${description}\n---\nInstructions\n`);
  return root;
}

describe("host skill sources", () => {
  it("parses quoted, multiline, and standard optional YAML frontmatter fields without confusing body examples", () => {
    expect(parseSkillMetadata([
      '\uFEFF---',
      'name: "code-review"',
      'description: >-',
      '  Review changes:',
      '  correctness and tests.',
      'license: Apache-2.0',
      'compatibility: Requires git',
      'allowed-tools: Bash(git:*) Read',
      'disable-model-invocation: true',
      'metadata:',
      '  owner: someone',
      '  revision: 2',
      '  internal: false',
      '---',
      'name: wrong',
    ].join("\r\n"))).toEqual({
      name: "code-review",
      description: "Review changes: correctness and tests.",
      license: "Apache-2.0",
      compatibility: "Requires git",
      "allowed-tools": "Bash(git:*) Read",
      "disable-model-invocation": true,
      metadata: { owner: "someone", revision: "2", internal: "false" },
    });
    expect(parseSkillMetadata("---\nname: minimal\ndescription: test\nlicense: ''\nmetadata: {}\ndisable-model-invocation: false\n---"))
      .toEqual({ name: "minimal", description: "test", "disable-model-invocation": false });
    for (const text of [
      "---\nname: a\nname: b\ndescription: test\n---",
      "---\nname: [a]\ndescription: test\n---",
      "---\nname: a\ndescription: ''\n---",
      "Body\n---\nname: a\ndescription: test\n---",
      "---\nname: a\ndescription: test",
      "---\nname: a\ndescription: test\ndisable-model-invocation: 'true'\n---",
      "---\nname: a\ndescription: test\nlicense: 123\n---",
      "---\nname: a\ndescription: test\nallowed-tools:\n  - Read\n---",
      "---\nname: a\ndescription: test\nmetadata: [a]\n---",
      "---\nname: a\ndescription: test\nmetadata:\n  nested:\n    a: 1\n---",
    ]) expect(() => parseSkillMetadata(text)).toThrow();
  });

  it("strips only leading frontmatter from SKILL.md instructions", () => {
    expect(skillDocumentBody("\uFEFF---\r\nname: a\r\ndescription: b\r\n---\r\n\r\n# Steps\r\n---\r\nmore")).toBe("\r\n# Steps\r\n---\r\nmore");
    expect(skillDocumentBody("---\nname: a\n---\nBody")).toBe("Body");
    expect(skillDocumentBody("Intro\n---\nname: a\n---\n")).toBe("Intro\n---\nname: a\n---\n");
  });

  it("refreshes explicitly and isolates invalid or ambiguous entries within a source", async () => {
    const { source, catalog } = setup();
    const a = skill(source, "a"); skill(source, "one", "same"); skill(source, "two", "same");
    const broken = skill(source, "broken"); writeFileSync(join(broken, "SKILL.md"), "---\nname: broken\n---");
    const first = await catalog.refresh(signal);
    expect(first[0]!.skills.map(skill => skill.name)).toEqual(["a"]);
    expect(first[0]!.issues.map(issue => issue.file).sort()).toEqual([join(broken, "SKILL.md"), join(source, "one", "SKILL.md"), join(source, "two", "SKILL.md")].sort());
    writeFileSync(join(a, "SKILL.md"), "---\nname: renamed\ndescription: Updated\n---");
    expect(catalog.skills()).toEqual(first);
    expect((await catalog.refresh(signal))[0]!.skills.map(skill => skill.name)).toEqual(["renamed"]);
  });

  it("retains same-name entries across sources with actual contributor provenance", async () => {
    const { base, source, catalog } = setup();
    skill(source, "shared"); const pluginRoot = join(base, "package"); skill(join(pluginRoot, "skills"), "shared");
    catalog.register("example.plugin", { path: path => packageAsset(pluginRoot, path) }, [{ id: "guides", path: "skills" }], [{ id: "environment", text: "Plugin environment" }]);
    const sources = await catalog.refresh(signal);
    expect(sources.map(source => source.skills.map(skill => [skill.name, skill.source.plugin]))).toEqual([[["shared", null]], [["shared", "example.plugin"]]]);
    expect(catalog.instructions()).toEqual([{ id: "example.plugin:environment", plugin: "example.plugin", text: "Plugin environment" }]);
    catalog.remove("example.plugin");
    expect(catalog.skills().map(source => source.plugin)).toEqual([null]);
    expect(catalog.instructions()).toEqual([]);
  });

  it("keeps a captured package binding across a source refresh", async () => {
    const { source, catalog } = setup();
    const old = skill(source, "old", "guide");
    const captured = (await catalog.refresh(signal))[0]!.skills[0]!;
    writeFileSync(join(old, "SKILL.md"), "---\nname: retired\ndescription: Old package\n---\nOld instructions");
    skill(source, "new", "guide", "New package"); await catalog.refresh(signal);
    expect(await catalog.read(captured, "SKILL.md", signal)).toContain("Old instructions");
    expect(catalog.skills()[0]!.skills.find(skill => skill.name === "guide")!.directory).toBe(join(source, "new"));
  });

  it("accepts symlink-installed packages while rejecting supporting files and metadata outside the package", async () => {
    const { base, source, catalog } = setup();
    const root = skill(base, "installed", "guide"); symlinkSync(root, join(source, "guide"), "dir");
    writeFileSync(join(root, "inside.md"), "Inside\n"); symlinkSync(join(root, "inside.md"), join(root, "alias.md"), "file");
    writeFileSync(join(base, "outside.md"), "Outside\n"); symlinkSync(join(base, "outside.md"), join(root, "external.md"), "file");
    const entry = (await catalog.refresh(signal))[0]!.skills[0]!;
    expect(await catalog.read(entry, "alias.md", signal)).toBe("Inside\n");
    for (const path of ["../outside.md", "external.md"]) await expect(catalog.read(entry, path, signal)).rejects.toMatchObject({ reason: "outside_skill" });
    await expect(catalog.read(entry, join(base, "outside.md"), signal)).rejects.toMatchObject({ reason: "invalid_skill_path" });
    expect(() => packageAsset(root, "external.md")).toThrow("outside the package");
    mkdirSync(join(source, "escape")); symlinkSync(join(root, "SKILL.md"), join(source, "escape", "SKILL.md"), "file");
    expect((await catalog.refresh(signal))[0]!.issues).toEqual([{ file: join(source, "escape", "SKILL.md"), message: "The file's symbolic link resolves outside the selected skill package." }]);
  });

  it("supports virtual plugin and resource skill providers alongside host directoryProvider helpers", async () => {
    const { source, catalog } = setup();
    skill(source, "disk-guide", "disk-guide", "On disk");
    const dirProvider = catalog.directoryProvider(source);
    expect((await dirProvider.list(signal)).skills.map(item => item.name)).toEqual(["disk-guide"]);
    expect(await dirProvider.read("disk-guide", "SKILL.md", signal)).toContain("Instructions");
    expect(catalog.parseSkillMetadata("---\nname: parsed\ndescription: Parsed\n---\nBody")).toEqual({ name: "parsed", description: "Parsed" });
    expect(catalog.skillDocumentBody("---\nname: parsed\ndescription: Parsed\n---\nBody")).toBe("Body");

    // Virtual plugin provider (async, no backing directory).
    catalog.register("example.virtual", { path: value => value }, [{
      id: "memory",
      provider: {
        async list() {
          return {
            skills: [
              { name: "virtual-guide", description: "From memory", "disable-model-invocation": true },
              { name: "dup", description: "First" },
              { name: "dup", description: "Second" },
            ],
          };
        },
        read(name, path) { return `plugin:${name}:${path}`; },
      },
    }], []);
    const refreshed = await catalog.refresh(signal);
    const virtualSource = refreshed.find(item => item.id === "example.virtual:memory")!;
    expect(virtualSource.directory).toBeUndefined();
    expect(virtualSource.skills).toHaveLength(1);
    expect(virtualSource.skills[0]).toMatchObject({ name: "virtual-guide", "disable-model-invocation": true });
    expect(virtualSource.skills[0]!.directory).toBeUndefined();
    expect(virtualSource.issues).toHaveLength(2);
    expect(await catalog.read(virtualSource.skills[0]!, "SKILL.md", signal)).toBe("plugin:virtual-guide:SKILL.md");
    expect(await catalog.read(virtualSource.skills[0]!, "references/extra.md", signal)).toBe("plugin:virtual-guide:references/extra.md");
    await expect(catalog.read(virtualSource.skills[0]!, "../escape.md", signal)).rejects.toMatchObject({ reason: "outside_skill" });

    // Dynamic resource-contributed virtual provider (live state, routed per resource instance).
    const refA = { sessionId: "s1", id: "res-a", kind: "example/bundle" };
    const refB = { sessionId: "s1", id: "res-b", kind: "example/bundle" };
    let version = 1;
    let present = new Set(["res-a", "res-b"]);
    catalog.bindResources(async refs => refs.filter(ref => present.has(ref.id)).map(resource => ({
      resource,
      contribution: {
        provider: {
          list: () => ({ skills: [{ name: "bundle-skill", description: `${resource.id}-v${version}` }] }),
          read: (name, path) => `${resource.id}:v${version}:${name}:${path}`,
        },
      },
    })));
    const [srcA, srcB] = await catalog.forResources([refA, refB], signal);
    expect(srcA!.directory).toBeUndefined();
    expect(srcA!.skills[0]!.description).toBe("res-a-v1");
    expect(await catalog.read(srcA!.skills[0]!, "SKILL.md", signal)).toBe("res-a:v1:bundle-skill:SKILL.md");
    expect(await catalog.read(srcB!.skills[0]!, "SKILL.md", signal)).toBe("res-b:v1:bundle-skill:SKILL.md");
    version = 2;
    expect((await catalog.forResources([refA], signal))[0]!.skills[0]!.description).toBe("res-a-v2");
    expect(await catalog.read(srcA!.skills[0]!, "SKILL.md", signal)).toBe("res-a:v2:bundle-skill:SKILL.md");
    present = new Set(["res-b"]);
    await expect(catalog.read(srcA!.skills[0]!, "SKILL.md", signal)).rejects.toMatchObject({ reason: "skill_not_found" });
  });
});
