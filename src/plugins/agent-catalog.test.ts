import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { AgentCatalogService, parseSkillMetadata, skillDocumentBody } from "./agent-catalog.ts";
import { bindAgentCatalog } from "./sdk/agent-catalog.ts";
import { RunLifecycle } from "./lifecycle.ts";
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
  it("parses standard optional fields, list-form allowed-tools, and preserves open frontmatter keys", () => {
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
      'globs:',
      '  - "src/**/*.ts"',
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
      frontmatter: {
        name: "code-review",
        description: "Review changes: correctness and tests.",
        license: "Apache-2.0",
        compatibility: "Requires git",
        "allowed-tools": "Bash(git:*) Read",
        "disable-model-invocation": true,
        globs: ["src/**/*.ts"],
        metadata: { owner: "someone", revision: 2, internal: false },
      },
    });
    expect(parseSkillMetadata("---\nname: list-tools\ndescription: test\nallowed-tools:\n  - Read\n  - Grep\n---")).toEqual({
      name: "list-tools",
      description: "test",
      "allowed-tools": "Read Grep",
      frontmatter: { name: "list-tools", description: "test", "allowed-tools": ["Read", "Grep"] },
    });
    expect(parseSkillMetadata("---\nname: minimal\ndescription: test\nlicense: ''\nmetadata: {}\ndisable-model-invocation: false\n---"))
      .toEqual({
        name: "minimal",
        description: "test",
        "disable-model-invocation": false,
        frontmatter: { name: "minimal", description: "test", license: "", metadata: {}, "disable-model-invocation": false },
      });
    for (const text of [
      "---\nname: a\nname: b\ndescription: test\n---",
      "---\nname: [a]\ndescription: test\n---",
      "---\nname: a\ndescription: ''\n---",
      "Body\n---\nname: a\ndescription: test\n---",
      "---\nname: a\ndescription: test",
      "---\nname: a\ndescription: test\ndisable-model-invocation: 'true'\n---",
      "---\nname: a\ndescription: test\nlicense: 123\n---",
      "---\nname: a\ndescription: test\nallowed-tools:\n  - 123\n---",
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

  it("supports virtual plugin providers with reactive subscribe, directoryProvider helpers, and peer resource skill providers", async () => {
    const { source, catalog } = setup();
    skill(source, "disk-guide", "disk-guide", "On disk");
    const dirProvider = catalog.directoryProvider(source);
    const dirEntry = (await dirProvider.list(signal)).skills[0]!;
    expect(dirEntry.name).toBe("disk-guide");
    expect(await dirProvider.read({ ...dirEntry, source: { id: source, plugin: null, directory: source }, enabled: true }, "SKILL.md", signal)).toContain("Instructions");
    expect(catalog.parseSkillMetadata("---\nname: parsed\ndescription: Parsed\ncustom: true\n---\nBody")).toEqual({
      name: "parsed", description: "Parsed", frontmatter: { name: "parsed", description: "Parsed", custom: true },
    });
    expect(catalog.skillDocumentBody("---\nname: parsed\ndescription: Parsed\n---\nBody")).toBe("Body");

    // Virtual plugin provider with reactive single-source invalidation (subscribe).
    let dynamicVersion = 1;
    let notifyChange!: () => void;
    let unsubscribed = false;
    let notifications = 0;
    catalog.subscribe(() => { notifications++; });
    catalog.register("example.virtual", { path: value => value }, [{
      id: "memory",
      provider: {
        async list() {
          return {
            skills: [
              { name: "virtual-guide", description: `From memory v${dynamicVersion}`, "disable-model-invocation": true, frontmatter: { tag: `v${dynamicVersion}` } },
              { name: "dup", description: "First" },
              { name: "dup", description: "Second" },
            ],
          };
        },
        read(entry, path) { return `plugin:${entry.name}:${path}`; },
        subscribe(notify) {
          notifyChange = notify;
          return () => { unsubscribed = true; };
        },
      },
    }], []);
    const refreshed = await catalog.refresh(signal);
    const virtualSource = refreshed.find(item => item.id === "example.virtual:memory")!;
    expect(virtualSource.directory).toBeUndefined();
    expect(virtualSource.skills).toHaveLength(1);
    expect(virtualSource.skills[0]).toMatchObject({ name: "virtual-guide", description: "From memory v1", "disable-model-invocation": true, frontmatter: { tag: "v1" } });
    expect(virtualSource.issues).toHaveLength(2);
    expect(await catalog.read(virtualSource.skills[0]!, "SKILL.md", signal)).toBe("plugin:virtual-guide:SKILL.md");
    await expect(catalog.read(virtualSource.skills[0]!, "../escape.md", signal)).rejects.toMatchObject({ reason: "outside_skill" });

    // Triggering subscribe refreshes only the dynamic source and notifies listeners.
    const notified = new Promise<void>(resolve => {
      const stop = catalog.subscribe(() => { stop(); resolve(); });
    });
    const beforeNotify = notifications;
    dynamicVersion = 2;
    notifyChange();
    await notified;
    expect(notifications).toBe(beforeNotify + 1);
    expect(catalog.skills().find(item => item.id === "example.virtual:memory")?.skills[0]?.description).toBe("From memory v2");
    catalog.remove("example.virtual");
    expect(unsubscribed).toBe(true);

    // Peer resource skill providers: multiple plugins extend the same resource kind with live and cached policies.
    const refA = { sessionId: "s1", id: "res-a", kind: "example/bundle" };
    const refB = { sessionId: "s1", id: "res-b", kind: "example/bundle" };
    let version = 1;
    let cachedListCalls = 0;
    let present = new Set(["res-a", "res-b"]);
    catalog.bindResources(refs => refs.filter(ref => present.has(ref.id)).map(ref => ({ ref, title: ref.id, data: { id: ref.id } })));
    catalog.register("plugin.live", { path: value => value }, [], [], [{
      id: "bundle-live",
      kind: "example/bundle",
      resolve: snapshot => [{
        provider: {
          list: () => ({ skills: [{ name: "bundle-skill", description: `${snapshot.ref.id}-v${version}` }] }),
          read: (entry, path) => `${snapshot.ref.id}:v${version}:${entry.name}:${path}`,
        },
      }],
    }]);
    catalog.register("plugin.cached", { path: value => value }, [], [], [{
      id: "bundle-cached",
      kind: "example/bundle",
      resolve: snapshot => [{
        cache: "until-refresh",
        provider: {
          list: () => {
            cachedListCalls++;
            return { skills: [{ name: "cached-skill", description: `${snapshot.ref.id}-cached-v${version}` }] };
          },
          read: (entry, path) => `cached:${snapshot.ref.id}:${entry.name}:${path}`,
        },
      }],
    }]);

    const firstResources = await catalog.forResources([refA, refB], signal);
    const liveA = firstResources.find(item => item.plugin === "plugin.live" && item.resource?.id === "res-a")!;
    const liveB = firstResources.find(item => item.plugin === "plugin.live" && item.resource?.id === "res-b")!;
    const cachedA = firstResources.find(item => item.plugin === "plugin.cached" && item.resource?.id === "res-a")!;
    expect(liveA.skills[0]!.description).toBe("res-a-v1");
    expect(cachedA.skills[0]!.description).toBe("res-a-cached-v1");
    expect(await catalog.read(liveA.skills[0]!, "SKILL.md", signal)).toBe("res-a:v1:bundle-skill:SKILL.md");
    expect(await catalog.read(liveB.skills[0]!, "SKILL.md", signal)).toBe("res-b:v1:bundle-skill:SKILL.md");
    expect(await catalog.read(cachedA.skills[0]!, "SKILL.md", signal)).toBe("cached:res-a:cached-skill:SKILL.md");

    // Live provider sees v2 immediately; cached provider stays at v1 without re-listing until refresh.
    const callsAfterFirst = cachedListCalls;
    version = 2;
    const secondA = await catalog.forResources([refA], signal);
    expect(secondA.find(item => item.plugin === "plugin.live")!.skills[0]!.description).toBe("res-a-v2");
    expect(secondA.find(item => item.plugin === "plugin.cached")!.skills[0]!.description).toBe("res-a-cached-v1");
    expect(cachedListCalls).toBe(callsAfterFirst);
    await catalog.refresh(signal);
    expect((await catalog.forResources([refA], signal)).find(item => item.plugin === "plugin.cached")!.skills[0]!.description).toBe("res-a-cached-v2");

    present = new Set(["res-b"]);
    await expect(catalog.read(liveA.skills[0]!, "SKILL.md", signal)).rejects.toMatchObject({ reason: "skill_not_found" });
  });

  it("preserves prior snapshots during async refreshes, ignores stale concurrent refreshes, and isolates resource errors", async () => {
    const { source, catalog } = setup();
    skill(source, "disk", "disk", "Disk skill");
    let resolvePending!: (value: { skills: { name: string; description: string }[] }) => void;
    let call = 0;
    catalog.register("example.async", { path: value => value }, [{
      id: "slow",
      provider: {
        list() {
          call++;
          if (call === 1) return Promise.resolve({ skills: [{ name: "v1", description: "First" }] });
          if (call === 2) return new Promise(resolve => { resolvePending = resolve; });
          return Promise.resolve({ skills: [{ name: "v3", description: "Newest" }] });
        },
        read: entry => entry.name,
      },
    }], []);

    await catalog.refresh(signal);
    expect(catalog.skills().flatMap(item => item.skills.map(s => s.name))).toEqual(["disk", "v1"]);

    // Starting a second slow async refresh keeps the existing complete snapshot intact until it settles.
    const slowRefresh = catalog.refresh(signal);
    expect(catalog.skills().flatMap(item => item.skills.map(s => s.name))).toEqual(["disk", "v1"]);

    // A newer refresh finishing first wins over the earlier slow refresh resolving later.
    await catalog.refresh(signal);
    expect(catalog.skills().flatMap(item => item.skills.map(s => s.name))).toEqual(["disk", "v3"]);
    resolvePending({ skills: [{ name: "v2-stale", description: "Stale" }] });
    await slowRefresh;
    expect(catalog.skills().flatMap(item => item.skills.map(s => s.name))).toEqual(["disk", "v3"]);

    // Bound plugin views reuse the same cloned snapshot reference until the host catalog refreshes.
    const runs = new RunLifecycle(() => {}).group("call");
    const bound = bindAgentCatalog(catalog, runs, () => {});
    const firstView = bound.skills();
    expect(bound.skills()).toBe(firstView);
    const refreshedView = await bound.refresh(signal);
    expect(refreshedView).not.toBe(firstView);
    expect(bound.skills()).toBe(refreshedView);

    // Per-provider resource errors become issues without dropping skills from healthy providers.
    const okRef = { sessionId: "s1", id: "ok", kind: "example/dir" };
    catalog.bindResources(refs => refs.map(ref => ({ ref, title: ref.id, data: {} })));
    catalog.register("plugin.broken", { path: value => value }, [], [], [{
      id: "broken",
      kind: "example/dir",
      resolve: () => { throw new Error("Resource unreadable"); },
    }]);
    catalog.register("plugin.healthy", { path: value => value }, [], [], [{
      id: "healthy",
      kind: "example/dir",
      resolve: () => [{ provider: { list: () => ({ skills: [{ name: "ok-skill", description: "Healthy" }] }), read: () => "ok" } }],
    }]);
    const resourceSources = await catalog.forResources([okRef], signal);
    expect(resourceSources.find(item => item.plugin === "plugin.broken")!.issues).toEqual([{ file: "plugin.broken:broken:ok", message: "Resource unreadable" }]);
    expect(resourceSources.find(item => item.plugin === "plugin.healthy")!.skills.map(s => s.name)).toEqual(["ok-skill"]);
  });

  it("rejects circular YAML anchors with invalid_skill, preserves shared DAG anchors, and ignores null metadata values", () => {
    expect(() => parseSkillMetadata("---\nname: cyclic\ndescription: test\na: &a [*a]\n---")).toThrow(expect.objectContaining({ reason: "invalid_skill" }));
    expect(parseSkillMetadata("---\nname: shared\ndescription: test\nx: &x\n  k: 1\ny: *x\nmetadata:\n  owner: team\n  note:\n---")).toEqual({
      name: "shared",
      description: "test",
      metadata: { owner: "team" },
      frontmatter: { name: "shared", description: "test", x: { k: 1 }, y: { k: 1 }, metadata: { owner: "team", note: null } },
    });
  });

  it("verifies resource existence before reading cached or directory resource skills and isolates fallback declarations", async () => {
    const { base, catalog } = setup();
    const resSkillsDir = join(base, "res-skills");
    mkdirSync(resSkillsDir);
    skill(resSkillsDir, "dir-skill", "dir-skill", "Directory resource skill");

    const ref = { sessionId: "s1", id: "res-1", kind: "example/workspace" };
    let present = true;
    let resourceVersion = 1;
    let unrelatedCalls = 0;
    catalog.bindResources(refs => present
      ? refs.filter(item => item.id === ref.id).map(item => ({ ref: item, title: "Workspace", data: { version: resourceVersion } }))
      : []);

    catalog.register("plugin.dir", { path: value => value }, [], [], [{
      id: "dir",
      kind: "example/workspace",
      resolve: () => [{ directory: resSkillsDir, cache: "until-refresh" }],
    }]);
    catalog.register("plugin.cached", { path: value => value }, [], [], [{
      id: "cached",
      kind: "example/workspace",
      resolve: snapshot => [{
        cache: "until-refresh",
        provider: {
          list: () => ({ skills: [{ name: "cached-skill", description: `v${(snapshot.data as { version: number }).version}` }] }),
          read: () => `cached-v${(snapshot.data as { version: number }).version}`,
        },
      }],
    }]);
    catalog.register("plugin.live", { path: value => value }, [], [], [
      {
        id: "unrelated",
        kind: "example/workspace",
        resolve: () => { unrelatedCalls++; throw new Error("Should not be called"); },
      },
      {
        id: "target",
        kind: "example/workspace",
        resolve: () => [{
          id: " sub ",
          provider: {
            list: () => ({ skills: [{ name: "live-skill", description: "Live" }] }),
            read: () => "live-body",
          },
        }],
      },
    ]);

    const sources = await catalog.forResources([ref], signal);
    const dirSkill = sources.find(item => item.plugin === "plugin.dir")!.skills[0]!;
    const cachedSkill = sources.find(item => item.plugin === "plugin.cached")!.skills[0]!;
    const liveSkill = sources.find(item => item.plugin === "plugin.live" && item.skills.length)!.skills[0]!;
    expect(liveSkill.source.id).toBe("plugin.live:target:res-1:sub");
    expect(await catalog.read(dirSkill, "SKILL.md", signal)).toContain("Instructions");
    expect(await catalog.read(cachedSkill, "SKILL.md", signal)).toBe("cached-v1");

    // Fallback read skips unrelated declarations whose source prefix does not match.
    unrelatedCalls = 0;
    expect(await catalog.read(liveSkill, "SKILL.md", signal)).toBe("live-body");
    expect(unrelatedCalls).toBe(0);

    // Changing resource data invalidates the cached until-refresh provider without needing a full refresh.
    resourceVersion = 2;
    expect(await catalog.read(cachedSkill, "SKILL.md", signal)).toBe("cached-v2");

    // Removing the resource rejects both directory-backed and cached virtual resource skill reads.
    present = false;
    await expect(catalog.read(dirSkill, "SKILL.md", signal)).rejects.toMatchObject({ reason: "skill_not_found" });
    await expect(catalog.read(cachedSkill, "SKILL.md", signal)).rejects.toMatchObject({ reason: "skill_not_found" });
  });

  it("returns a rejected promise when refresh is called with an aborted signal and notifies listeners on plugin removal", async () => {
    const { catalog } = setup();
    const aborted = new AbortController();
    aborted.abort(new Error("already aborted"));
    let syncThrew = false;
    let promise: Promise<unknown> | undefined;
    try { promise = catalog.refresh(aborted.signal); }
    catch { syncThrew = true; }
    expect(syncThrew).toBe(false);
    await expect(promise).rejects.toThrow("already aborted");

    // Mid-loop abort after an earlier async source starts must reject cleanly without unhandled rejections.
    const midAbort = new AbortController();
    catalog.register("plugin.first", { path: value => value }, [{
      id: "async",
      provider: {
        list: sig => new Promise((_, reject) => {
          sig.addEventListener("abort", () => reject(new Error("async aborted")), { once: true });
        }),
        read: () => "",
      },
    }], []);
    catalog.register("plugin.second", { path: value => value }, [{
      id: "aborter",
      provider: {
        list: () => {
          midAbort.abort(new Error("aborted mid-loop"));
          return { skills: [] };
        },
        read: () => "",
      },
    }], []);
    await expect(catalog.refresh(midAbort.signal)).rejects.toThrow("aborted mid-loop");
    catalog.remove("plugin.first");
    catalog.remove("plugin.second");

    // Removing a snapshotted plugin source notifies catalog listeners.
    catalog.register("plugin.removable", { path: value => value }, [{
      id: "mem",
      provider: { list: () => ({ skills: [{ name: "temp", description: "Temp" }] }), read: () => "body" },
    }], []);
    await catalog.refresh(signal);
    let notifications = 0;
    catalog.subscribe(() => { notifications++; });
    catalog.remove("plugin.removable");
    expect(notifications).toBe(1);
    expect(catalog.skills().some(item => item.plugin === "plugin.removable")).toBe(false);
  });

  it("records an issue when a resource skill declaration emits duplicate source ids", async () => {
    const { catalog } = setup();
    const ref = { sessionId: "s1", id: "res-dup", kind: "example/bundle" };
    catalog.bindResources(refs => refs.map(item => ({ ref: item, title: item.id, data: {} })));
    catalog.register("plugin.dup", { path: value => value }, [], [], [{
      id: "bundle",
      kind: "example/bundle",
      resolve: () => [
        { provider: { list: () => ({ skills: [{ name: "first", description: "First" }] }), read: () => "first" } },
        { id: "  ", provider: { list: () => ({ skills: [{ name: "second", description: "Second" }] }), read: () => "second" } },
      ],
    }]);

    const sources = await catalog.forResources([ref], signal);
    expect(sources).toHaveLength(1);
    expect(sources[0]!.skills.map(item => item.name)).toEqual(["first"]);
    expect(sources[0]!.issues).toEqual([
      expect.objectContaining({ file: "plugin.dup:bundle:res-dup", message: expect.stringContaining("Duplicate resource skill source") }),
    ]);
  });

  it("tracks persisted enablement for global skills, marks resource skills enabled, and preserves toggles across refreshes", async () => {
    const base = realpathSync(mkdtempSync(join(tmpdir(), "asterism-skills-"))); roots.push(base);
    const source = join(base, "skills"); mkdirSync(source);
    const projectSkills = join(base, "project-skills"); mkdirSync(projectSkills);
    const reviewDir = skill(source, "review", "review", "User review");
    skill(projectSkills, "review", "review", "Project review");

    const saved = new Map<string, { source: string; name: string }>();
    const store = {
      disabledSkills: () => [...saved.values()],
      setSkillEnabled(src: string, name: string, enabled: boolean) {
        const key = `${src}\u0000${name}`;
        if (enabled) saved.delete(key);
        else saved.set(key, { source: src, name });
      },
    };
    const catalog = new AgentCatalogService([source], store);
    let releaseAsync!: () => void;
    let asyncBlocking = false;
    catalog.register("plugin.pack", { path: value => value }, [{
      id: "virtual",
      provider: {
        list: async () => {
          if (asyncBlocking) await new Promise<void>(resolve => { releaseAsync = resolve; });
          return { skills: [{ name: "guide", description: "Plugin guide" }] };
        },
        read: () => "guide text",
      },
    }], [], [{
      id: "dir",
      kind: "example/dir",
      resolve: () => [{ directory: projectSkills }],
    }]);
    const ref = { sessionId: "s1", id: "dir-1", kind: "example/dir" };
    catalog.bindResources(refs => refs.map(item => ({ ref: item, title: item.id, data: {} })));

    const initial = await catalog.refresh(signal);
    expect(initial.find(item => item.id === source)?.skills[0]).toMatchObject({ name: "review", enabled: true });
    expect(initial.find(item => item.id === "plugin.pack:virtual")?.skills[0]).toMatchObject({ name: "guide", enabled: true });
    const resourceSources = await catalog.forResources([ref], signal);
    expect(resourceSources[0]!.skills[0]!.enabled).toBe(true);

    let notifications = 0;
    catalog.subscribe(() => { notifications++; });
    const afterDisable = catalog.setEnabled(source, "review", false);
    expect(afterDisable).not.toBe(initial);
    expect(notifications).toBe(1);
    expect(afterDisable.find(item => item.id === source)?.skills[0]?.enabled).toBe(false);
    expect(store.disabledSkills()).toEqual([{ source, name: "review" }]);
    // Disabled skills remain readable through the host catalog for Settings preview.
    expect(await catalog.read(afterDisable.find(item => item.id === source)!.skills[0]!, "SKILL.md", signal)).toContain("Instructions");
    // Missing skills reject without mutating persisted state.
    expect(() => catalog.setEnabled(source, "missing", false)).toThrow(/absent/);
    expect(store.disabledSkills()).toEqual([{ source, name: "review" }]);

    // Toggling during an in-flight async refresh must not be overwritten when the refresh settles.
    asyncBlocking = true;
    const refreshing = catalog.refresh(signal);
    catalog.setEnabled("plugin.pack:virtual", "guide", false);
    releaseAsync();
    const afterRefresh = await refreshing;
    expect(afterRefresh.find(item => item.id === source)?.skills[0]?.enabled).toBe(false);
    expect(afterRefresh.find(item => item.id === "plugin.pack:virtual")?.skills[0]?.enabled).toBe(false);

    // Deleting a skill retains its disabled record; restoring the skill keeps it disabled.
    asyncBlocking = false;
    rmSync(reviewDir, { recursive: true, force: true });
    await catalog.refresh(signal);
    expect(catalog.skills().find(item => item.id === source)?.skills).toEqual([]);
    expect(store.disabledSkills()).toContainEqual({ source, name: "review" });
    skill(source, "review", "review", "Restored review");
    const restored = new AgentCatalogService([source], store);
    await restored.refresh(signal);
    expect(restored.skills().find(item => item.id === source)?.skills[0]?.enabled).toBe(false);
  });
});
