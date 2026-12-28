import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { defineAgentPreparer, defineResourceContext, readResourceContext } from "@asterism-app/builtin-api/runtime";
import type { AgentCatalog, PluginContext } from "@asterism-app/sdk/runtime";
import { pluginNamespace, type ResourceRef, type ResourceSnapshot, type TransformerDirectory } from "@asterism-app/sdk/contracts";
import { z } from "zod";
import { createRequestAssembly } from "./preparation.ts";
import { SkillCatalog } from "../skills/catalog.ts";
import { Directory } from "../filesystem/contract.ts";
import { directoryContext } from "../filesystem/runtime.ts";

const participant = { identity: { kind: "agent" as const }, access: { id: "agent-1" } };
const sharedTransformers: TransformerDirectory = {
  capture() { throw new Error("Unused in agent preparation test"); },
};
function context(id: string, catalog: AgentCatalog, controller: AbortController): PluginContext {
  return {
    id, transformers: sharedTransformers, agentCatalog: catalog, lifetime: { signal: controller.signal },
  } as unknown as PluginContext;
}
function emptyCatalog(overrides: Partial<AgentCatalog> = {}): AgentCatalog {
  return {
    skills: () => [],
    forResources: async () => [],
    instructions: () => [],
    refresh: async () => [],
    read: async () => "",
    parseSkillMetadata: () => ({ name: "", description: "" }),
    skillDocumentBody: text => text,
    directoryProvider: () => ({ list: () => ({ skills: [] }), read: () => "" }),
    ...overrides,
  };
}

describe("Agent request preparation", () => {
  it.each(["", " \n "])("omits an empty role without losing resource context, and includes user-written instructions: %j", async systemPrompt => {
    const catalog = emptyCatalog();
    const home = await mkdtemp(join(tmpdir(), "asterism-agent-home-"));
    const project = await mkdtemp(join(tmpdir(), "asterism-agent-project-"));
    const controller = new AbortController();
    try {
      const projectFile = join(project, "AGENTS.md");
      await writeFile(projectFile, "Project context");
      const realProjectFile = await realpath(projectFile);
      const dirSnapshot: ResourceSnapshot = { ref: { sessionId: "s1", id: "dir-1", kind: Directory.kind }, title: "Project", data: { path: project } };
      const plugin = context("asterism.builtin", catalog, controller);
      directoryContext.setup(plugin);
      const assemble = createRequestAssembly(plugin, new SkillCatalog(catalog), home);
      const empty = await assemble.forRequest({ id: "general", systemPrompt }, [dirSnapshot], participant);
      expect(empty.blocks.map(block => block.kind)).toEqual(["context", "identity"]);
      const identity = expect.stringContaining('<identity kind="agent" resource-id="agent-1">');
      expect(empty.system.blocks.map(block => block.text)).toEqual([`<context file="${realProjectFile}">\nProject context\n</context>`, identity]);
      const written = await assemble.forRequest({ id: "general", systemPrompt: "My instructions" }, [dirSnapshot], participant);
      expect(written.system.blocks.map(block => block.text)).toEqual([
        '<agent role="general">\nMy instructions\n</agent>', `<context file="${realProjectFile}">\nProject context\n</context>`, identity,
      ]);
    } finally {
      controller.abort();
      await rm(home, { recursive: true, force: true });
      await rm(project, { recursive: true, force: true });
    }
  });

  it("separates a Reactor's resource identity from a delegated task on the same role and escapes their addresses", async () => {
    const catalog = emptyCatalog();
    const assemble = createRequestAssembly(context("asterism.builtin", catalog, new AbortController()), new SkillCatalog(catalog), "/nonexistent-home");
    const role = { id: "worker", systemPrompt: "Work" };
    const reactor = await assemble.forRequest(role, [], { identity: { kind: "reactor" }, access: { id: 'r"1' } });
    const delegated = await assemble.forRequest(role, [], { identity: { kind: "subagent", taskId: "a&b" }, access: { id: "pool-1" } });
    expect(reactor.system.blocks.slice(0, -1)).toEqual(delegated.system.blocks.slice(0, -1));
    expect(reactor.system.blocks.at(-1)?.text).toContain('<identity kind="reactor" resource-id="r&quot;1">');
    expect(delegated.system.blocks.at(-1)?.text).toContain('<identity kind="subagent" task-id="a&amp;b">');
    expect(delegated.system.blocks.at(-1)?.text).not.toContain("pool-1");
  });

  it("reads global and linked directory AGENTS.md anew without caching and deduplicates identical paths", async () => {
    const catalog = emptyCatalog();
    const home = await mkdtemp(join(tmpdir(), "asterism-agent-home-"));
    const project = await mkdtemp(join(tmpdir(), "asterism-agent-project-"));
    const controller = new AbortController();
    try {
      const globalDir = join(home, ".agents");
      await mkdir(globalDir);
      const file = join(globalDir, "AGENTS.md");
      await writeFile(file, "Personal defaults");
      const globalPath = await realpath(file);
      const projectFile = join(project, "AGENTS.md");
      await writeFile(projectFile, "Project v1");
      const projectPath = await realpath(projectFile);
      let linked: ResourceSnapshot[] = [
        { ref: { sessionId: "s1", id: "dir-global", kind: Directory.kind }, title: "Global", data: { path: globalDir } },
        { ref: { sessionId: "s1", id: "dir-project", kind: Directory.kind }, title: "Project", data: { path: project } },
      ];
      const plugin = context("asterism.builtin", catalog, controller);
      directoryContext.setup(plugin);
      const assemble = createRequestAssembly(plugin, new SkillCatalog(catalog), home);
      const role = { id: "general", systemPrompt: "" };
      expect((await assemble.forRequest(role, linked, participant)).blocks.filter(block => block.kind === "context")).toMatchObject([
        { kind: "context", file: globalPath, text: "Personal defaults" },
        { kind: "context", file: projectPath, text: "Project v1" },
      ]);
      await writeFile(projectFile, "Project v2");
      expect((await assemble.forRequest(role, linked, participant)).blocks.filter(block => block.kind === "context")).toMatchObject([
        { kind: "context", file: globalPath, text: "Personal defaults" },
        { kind: "context", file: projectPath, text: "Project v2" },
      ]);
      linked = [];
      await writeFile(file, "Updated defaults");
      expect((await assemble.forRequest(role, linked, participant)).blocks.filter(block => block.kind === "context")).toMatchObject([
        { kind: "context", file: globalPath, text: "Updated defaults" },
      ]);
    } finally {
      controller.abort();
      await rm(home, { recursive: true, force: true });
      await rm(project, { recursive: true, force: true });
    }
  });

  it("starts every resource context provider even when another throws synchronously", async () => {
    const catalog = emptyCatalog();
    const ns = pluginNamespace("test.context");
    const Failing = ns.resource("failing", z.object({}));
    const Pending = ns.resource("pending", z.object({}));
    const controller = new AbortController();
    const plugin = context("test.context", catalog, controller);
    let finish!: () => void, started = false, completed = false;
    const gate = new Promise<void>(resolve => { finish = resolve; });
    defineResourceContext(Failing, () => { throw new Error("Context failed."); }).setup(plugin);
    defineResourceContext(Pending, async () => { started = true; await gate; completed = true; return []; }).setup(plugin);
    const work = readResourceContext(plugin, [
      { ref: { sessionId: "s1", id: "r1", kind: Failing.kind }, title: "First", data: {} },
      { ref: { sessionId: "s1", id: "r2", kind: Pending.kind }, title: "Second", data: {} },
    ]);
    await Promise.resolve();
    try { expect(started).toBe(true); }
    finally { finish(); }
    await expect(work).rejects.toThrow("Context failed.");
    expect(completed).toBe(true);
    controller.abort();
  });

  it("composes preparers in registration order, keeps provenance, and isolates prepared results", () => {
    const source = { id: "example.skills:main", plugin: "example.skills", directory: "/skills" };
    const catalog = emptyCatalog({
      skills: () => [{ ...source, issues: [], skills: ["keep", "remove"].map(name => ({ name, description: name, directory: `/skills/${name}`, source, enabled: true })) }],
      instructions: () => [{ id: "example.instructions:one", plugin: "example.instructions", text: "Original" }],
    });
    const first = new AbortController(), second = new AbortController();
    defineAgentPreparer({ id: "filter", prepare(value) {
      value.skills = value.skills.filter(skill => skill.name === "keep");
      value.blocks[0]!.text = "Edited";
    } }).setup(context("example.first", catalog, first));
    let retained: import("@asterism-app/builtin-api/runtime").AgentPreparation | undefined;
    defineAgentPreparer({ id: "append", prepare(value) {
      expect(value.blocks[0]!.text).toBe("Edited");
      value.blocks[0]!.text += " after filtering";
      retained = value;
    } }).setup(context("example.second", catalog, second));
    const assemble = createRequestAssembly(context("asterism.builtin", catalog, new AbortController()), new SkillCatalog(catalog));
    const prepared = assemble.estimate({ id: "worker", systemPrompt: "Work" }, participant.access.id);
    expect(prepared.skills.map(skill => [skill.name, skill.source.plugin])).toEqual([["keep", "example.skills"]]);
    expect(prepared.blocks[0]).toMatchObject({ text: "Edited after filtering", source: { id: "example.instructions:one", plugin: "example.instructions" } });
    retained!.blocks[0]!.text = "Later mutation";
    expect(prepared.system.blocks[0]!.text).toContain("Edited after filtering");
    expect(prepared.system.blocks[0]!.text).not.toContain("Later mutation");
    second.abort(); first.abort();
    expect(assemble.estimate({ id: "worker", systemPrompt: "Work" }, participant.access.id).blocks[0]!.text).toBe("Original");
  });

  it("exposes the full catalog (including linked resource skills) to preparers and omits disable-model-invocation skills only during prompt projection", async () => {
    const source = { id: "/user", plugin: null, directory: "/user" };
    const dirRef: ResourceRef = { sessionId: "s1", id: "dir-1", kind: Directory.kind };
    const dirSource = { id: "/project/.agents/skills", plugin: null, directory: "/project/.agents/skills", resource: dirRef };
    const catalog = emptyCatalog({
      skills: () => [{
        ...source, issues: [], skills: [
          { name: "drop", description: "Drop in preparer", directory: "/user/drop", source, enabled: true },
          { name: "manual", description: "Manual only", directory: "/user/manual", source, enabled: true, "disable-model-invocation": true },
          { name: "visible", description: "Visible", directory: "/user/visible", source, enabled: true, "disable-model-invocation": false },
        ],
      }],
      forResources: async refs => refs.some(ref => ref.id === dirRef.id) ? [{
        ...dirSource, issues: [], skills: [
          { name: "project", description: "Project skill", directory: "/project/.agents/skills/project", source: dirSource, enabled: true },
          { name: "project-manual", description: "Project manual", directory: "/project/.agents/skills/project-manual", source: dirSource, enabled: true, "disable-model-invocation": true },
        ],
      }] : [],
    });
    const seenByPreparer: string[] = [];
    const controller = new AbortController();
    defineAgentPreparer({ id: "filter-drop", prepare(value) {
      seenByPreparer.push(...value.skills.map(skill => skill.name));
      value.skills = value.skills.filter(skill => skill.name !== "drop");
    } }).setup(context("example.preparer", catalog, controller));
    const dirSnapshot: ResourceSnapshot = { ref: dirRef, title: "Project", data: { path: "/project" } };
    const assemble = createRequestAssembly(context("asterism.builtin", catalog, new AbortController()), new SkillCatalog(catalog), "/nonexistent-home");
    const prepared = await assemble.forRequest({ id: "worker", systemPrompt: "" }, [dirSnapshot], participant);
    expect(seenByPreparer).toEqual(["drop", "manual", "project", "project-manual", "visible"]);
    expect(prepared.skills.map(skill => skill.name)).toEqual(["manual", "project", "project-manual", "visible"]);
    expect(prepared.skillCount).toBe(2);
    expect(prepared.catalogBlock?.text).toContain('"name":"visible"');
    expect(prepared.catalogBlock?.text).toContain('"name":"project"');
    expect(prepared.catalogBlock?.text).not.toContain('"name":"manual"');
    expect(prepared.catalogBlock?.text).not.toContain('"name":"project-manual"');
    expect(prepared.catalogBlock?.text).not.toContain('"name":"drop"');
    controller.abort();

    const onlyManual = emptyCatalog({
      skills: () => [{
        ...source, issues: [], skills: [
          { name: "manual", description: "Manual only", directory: "/user/manual", source, enabled: true, "disable-model-invocation": true },
        ],
      }],
    });
    const manualOnlyPrepared = createRequestAssembly(context("asterism.builtin", onlyManual, new AbortController()), new SkillCatalog(onlyManual))
      .estimate({ id: "worker", systemPrompt: "" }, participant.access.id);
    expect(manualOnlyPrepared.skills.map(skill => skill.name)).toEqual(["manual"]);
    expect(manualOnlyPrepared.catalogBlock).toBeNull();
  });

  it("deduplicates identical AGENTS.md paths across multiple linked directories in a captured resource set", async () => {
    const catalog = emptyCatalog();
    const home = await mkdtemp(join(tmpdir(), "asterism-agent-home-"));
    const project = await mkdtemp(join(tmpdir(), "asterism-agent-project-"));
    const controller = new AbortController();
    try {
      const projectFile = join(project, "AGENTS.md");
      await writeFile(projectFile, "Shared instructions");
      const realProjectFile = await realpath(projectFile);
      const dirOne: ResourceSnapshot = { ref: { sessionId: "s1", id: "dir-1", kind: Directory.kind }, title: "One", data: { path: project } };
      const dirTwo: ResourceSnapshot = { ref: { sessionId: "s1", id: "dir-2", kind: Directory.kind }, title: "Two", data: { path: project } };
      const plugin = context("asterism.builtin", catalog, controller);
      directoryContext.setup(plugin);
      const assemble = createRequestAssembly(plugin, new SkillCatalog(catalog), home);
      const prepared = await assemble.forRequest({ id: "general", systemPrompt: "" }, [dirOne, dirTwo], participant, controller.signal);
      expect(prepared.blocks.filter(block => block.kind === "context")).toMatchObject([
        { kind: "context", file: realProjectFile, text: "Shared instructions" },
      ]);
    } finally {
      controller.abort();
      await rm(home, { recursive: true, force: true });
      await rm(project, { recursive: true, force: true });
    }
  });
});
