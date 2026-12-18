import { mkdtempSync, mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import * as runtimeModules from "../plugins/loader.ts";
import { BuiltinApplicationService as ApplicationService } from "../../../../packages/builtin/src/testing.ts";
import { Directory } from "../../../../packages/builtin/src/filesystem/contract.ts";
import { SkillList, ReadSkillFile } from "../../../../packages/builtin/src/skills/contract.ts";
import { RefreshSkills } from "../shared/skills.ts";
import { defineData, defineImplementation, defineTool } from "@asterism-app/sdk/contracts";
import { implement, toolCaller } from "../tools/testing.ts";
import { ToolRegistry } from "../tools/registry.ts";
import { AgentCapabilities, type ToolPolicy } from "../execution/capabilities.ts";
import { executeCoreBatch, coreDeclarations } from "../execution/core.ts";
import type { Json, ToolOutcome } from "../shared/model.ts";
import { foldWorkbench, type FoldedObject } from "../session/fold.ts";
import { ResourceRegistry } from "./registry.ts";

const roots: string[] = [];
const services: ApplicationService[] = [];
const signal = new AbortController().signal;
afterEach(async () => {
  for (const service of services.splice(0)) await service.close();
  vi.restoreAllMocks();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
function setup() {
  const base = mkdtempSync(join(tmpdir(), "core-res-")); roots.push(base);
  const root = join(base, "root");
  const outside = join(base, "outside");
  mkdirSync(root); mkdirSync(outside);
  mkdirSync(join(root, "subdir"));
  writeFileSync(join(root, "a.txt"), "hello"); writeFileSync(join(outside, "secret.txt"), "secret");
  const resource = { id: "d1", kind: "asterism.builtin/directory", title: "root", data: { path: root } } satisfies FoldedObject;
  const note: FoldedObject = { id: "n1", kind: "asterism.builtin/note", title: "Note", data: {} };
  let modules!: ReturnType<typeof runtimeModules.loadPlugins>;
  let agentCatalog!: Parameters<typeof runtimeModules.loadPlugins>[1]["shared"]["agentCatalog"];
  const createModules = runtimeModules.loadPlugins;
  const capture = vi.spyOn(runtimeModules, "loadPlugins").mockImplementation((...args) => {
    agentCatalog = args[1].shared.agentCatalog;
    modules = createModules(...args); return modules;
  });
  const service = new ApplicationService(join(base, "host")); services.push(service);
  capture.mockRestore();
  const sessionId = service.sessions.tree.create("Resources");
  for (const object of [resource, note]) service.sessions.tree.appendToTimeline(sessionId, {
    contract: "resource_created", source: null, recipient: null, model: null,
    data: { id: object.id, type: object.kind, title: object.title, data: object.data },
  });
  const { resources, tools } = modules;
  const scope = (linked: readonly FoldedObject[] = [resource], policy: ToolPolicy = () => true) =>
    new AgentCapabilities(resources, tools, linked, policy, toolCaller);
  return { root, outside, resource, note, resources, tools, scope, service, sessionId, agentCatalog };
}
/** Successful model projections are JSON text serialized once; parse them for structural assertions while unsuccessful outcomes remain text. */
const decode = (text: string): Json => { try { return JSON.parse(text) as Json; } catch { return text; } };
type Decoded = ToolOutcome extends infer O ? O extends ToolOutcome ? Omit<O, "model"> & { model: Json } : never : never;
async function invoke(capabilities: AgentCapabilities, name: string, args: Json): Promise<Decoded> {
  const results: ToolOutcome[] = [];
  const input = typeof args === "string" ? { kind: "freeform" as const, text: args } : { kind: "structured" as const, value: args };
  await executeCoreBatch([{ callId: "call", name, input }], capabilities, signal, (_call, outcome) => results.push(outcome));
  expect(results).toHaveLength(1);
  const outcome = results[0]!;
  const text = outcome.model.flatMap(part => part.kind === "text" ? [part.text] : []).join("\n");
  return { ...outcome, model: decode(text) } as Decoded;
}

describe("Tool/resource matching and authorization", () => {
  it("exposes linked directory .agents/skills directories only when present inside the directory root", async () => {
    const { root, resource, sessionId, agentCatalog } = setup();
    const ref = { sessionId, id: resource.id, kind: resource.kind };
    expect(await agentCatalog.forResources([ref], signal)).toEqual([]);
    const skillsDir = join(root, ".agents", "skills");
    mkdirSync(skillsDir, { recursive: true });
    expect(await agentCatalog.forResources([ref], signal)).toMatchObject([
      { directory: realpathSync(skillsDir), plugin: "asterism.builtin", resource: ref },
    ]);
  });

  it("request-captured directories and notes remain inspectable and writable after removal during the request, with access revoked on later requests", async () => {
    const { service, sessionId, resource, scope } = setup();
    await service.sessions.execute({ type: "resource.create", sessionId, kind: "asterism.builtin/note", creation: { id: "asterism.builtin/note.create" },
      input: { title: "Captured note", content: "before" }, position: { x: 0, y: 0 } });
    const note = foldWorkbench(service.sessions.tree.timeline(sessionId)).objects.find(object => object.title === "Captured note")!;
    const captured = scope([resource, note]);
    for (const object of [resource, note]) await service.sessions.execute({ type: "object.remove", sessionId, objectId: object.id });
    expect(await invoke(captured, "resource_inspect", { resource_id: resource.id })).toMatchObject({
      kind: "succeeded", data: { state: { title: "root", exists: true } },
    });
    expect(await invoke(captured, "resource_inspect", { resource_id: note.id })).toMatchObject({
      kind: "succeeded", data: { state: { title: "Captured note", available: true } },
    });
    expect(await invoke(captured, "resource_call_text", `${note.id} write\n--\nafter`))
      .toMatchObject({ kind: "succeeded", data: { changed: true } });
    expect(await invoke(captured, "resource_call", { resource_id: note.id, tool: "read", target: { anchored: false }, args: {} }))
      .toMatchObject({ kind: "succeeded", data: { rows: [{ content: "after", hash: null }] } });
    expect(await invoke(scope([]), "resource_call", { resource_id: note.id, tool: "read", args: {} }))
      .toMatchObject({ kind: "rejected", error: { code: "access_denied" } });
  });

  it("resource_call applies only to linked resources and points schema-invalid arguments to the inspect contract", async () => {
    const { scope } = setup();
    expect(await invoke(scope(), "resource_call", { resource_id: "d1", tool: "list", args: {} })).toMatchObject({ kind: "succeeded" });
    expect(await invoke(scope(), "resource_call", { resource_id: "d1", tool: "list", target: { path: 42 }, args: {} })).toMatchObject({ kind: "rejected", error: { code: "invalid_arguments" } });
    expect(await invoke(scope([]), "resource_call", { resource_id: "d1", tool: "list", args: {} })).toMatchObject({ kind: "rejected", error: { code: "access_denied" } });
    // Root values are validated by resource_call before resource lookup or implementation selection.
    for (const field of ["target", "args"]) for (const value of ['{"path":"."}', "{}", 42, true, []]) {
      expect(await invoke(scope(), "resource_call", { resource_id: "unlinked", tool: "list", [field]: value }))
        .toMatchObject({ kind: "rejected", error: { code: "invalid_arguments", message: expect.stringContaining(`resource_call.${field}`) } });
    }
  });


  it("validation errors preserve field locations and both top-level entries and resource implementations reject invalid arguments", async () => {
    const { scope } = setup();
    expect(await invoke(scope(), "resource_call", { resource_id: "d1", tool: "list", target: { path: 42, extra: true }, args: {} }))
      .toMatchObject({ kind: "rejected", error: { code: "invalid_arguments", message: expect.stringContaining("target.path") } });
    expect(await invoke(scope(), "resource_inspect", { resource_id: 42 })).toMatchObject({
      kind: "rejected", error: { code: "invalid_arguments", message: expect.stringContaining("resource_id") },
    });
  });

  it("list rejects ordinary files and non-directory parent paths and the same capability catalog supports retry after target correction", async () => {
    const { scope } = setup(), capabilities = scope();
    for (const path of ["a.txt", "a.txt/child"]) expect(await invoke(capabilities, "resource_call", { resource_id: "d1", tool: "list", target: { path }, args: {} }))
      .toMatchObject({ kind: "failed", error: { code: "not_directory" } });
    expect(await invoke(capabilities, "resource_call", { resource_id: "d1", tool: "list", target: { path: "subdir" }, args: {} })).toMatchObject({ kind: "succeeded" });
  });

  it("list matches directory support only and note calls return tool unavailable", async () => {
    const { resource, note, tools, scope } = setup();
    expect(tools.match(resource).some(tool => tool.tool.name === "list")).toBe(true);
    expect(tools.match(note).some(tool => tool.tool.name === "list")).toBe(false);
    expect(await invoke(scope([note]), "resource_call", { resource_id: note.id, tool: "list", args: {} }))
      .toMatchObject({ kind: "rejected", error: { code: "tool_unavailable" } });
  });

  it("list and inspect expose current resource-provided state while only inspect expands tools", async () => {
    const { root, resource, scope } = setup(), capabilities = scope();
    const listed = await invoke(capabilities, "resource_list", {});
    expect(listed).toMatchObject({ kind: "succeeded", model: { resources: [{
      resource_id: resource.id, type: resource.kind, title: "root", state: { path: root, exists: true },
    }] } });
    expect((listed.model as { resources: Json[] }).resources[0]).not.toHaveProperty("tools");
    expect(await invoke(capabilities, "resource_inspect", { resource_id: resource.id })).toMatchObject({
      kind: "succeeded", model: { state: { path: root, exists: true }, tools: expect.arrayContaining([expect.objectContaining({ name: "read" })]) },
    });
    rmSync(root, { recursive: true });
    expect(await invoke(capabilities, "resource_list", {})).toMatchObject({ kind: "succeeded", model: { resources: [{ state: { exists: false } }] } });
    expect(await invoke(capabilities, "resource_inspect", { resource_id: resource.id })).toMatchObject({ kind: "succeeded", model: { state: { exists: false } } });
  });

  it("resolves linked directory .agents/skills through host resource discovery with caching until refresh", async () => {
    const { root, resource, service, sessionId } = setup();
    const skillsDir = join(root, ".agents", "skills", "deploy");
    mkdirSync(skillsDir, { recursive: true });
    writeFileSync(join(skillsDir, "SKILL.md"), "---\nname: deploy\ndescription: First version\ndisable-model-invocation: true\n---\nSteps\n");
    const agent = await service.sessions.execute({
      type: "resource.create", sessionId, kind: "asterism.builtin/agent", creation: { id: "asterism.builtin/agent.create" },
      input: { title: "Worker", selection: { agent: "general", model: null, thinking: null } }, position: { x: 0, y: 0 },
    });
    const agentId = (agent as { objectId: string }).objectId;
    const receiver = { sessionId, id: agentId, kind: "asterism.builtin/agent" };
    const listSkills = async () => SkillList.output.parse(await service.sessions.calls.invoke(SkillList.id, { receiver }, { signal }, null, SkillList));
    // Before linking the directory, the agent does not see project skills.
    expect((await listSkills()).some(skill => skill.name === "deploy")).toBe(false);
    await service.sessions.execute({ type: "link.set", sessionId, receiverId: agentId, resourceId: resource.id, linked: true });
    const first = await listSkills();
    expect(first.find(skill => skill.name === "deploy")).toMatchObject({
      name: "deploy", description: "First version", "disable-model-invocation": true, source: { id: realpathSync(join(root, ".agents", "skills")), plugin: "asterism.builtin" },
    });
    expect(await service.sessions.calls.invoke(ReadSkillFile.id, { name: "deploy", path: "SKILL.md", receiver }, { signal }, null, ReadSkillFile))
      .toMatchObject({ text: expect.stringContaining("Steps") });
    // Cached until explicit refresh.
    writeFileSync(join(skillsDir, "SKILL.md"), "---\nname: deploy\ndescription: Updated version\n---\nNew steps\n");
    expect((await listSkills()).find(skill => skill.name === "deploy")?.description).toBe("First version");
    await service.sessions.calls.invoke(RefreshSkills.id, {}, { signal }, null, RefreshSkills);
    expect((await listSkills()).find(skill => skill.name === "deploy")?.description).toBe("Updated version");
  });

  it("contributes builtin workflow skills and lets linked directories override them", async () => {
    const { root, resource, service, sessionId } = setup();
    const agent = await service.sessions.execute({
      type: "resource.create", sessionId, kind: "asterism.builtin/agent", creation: { id: "asterism.builtin/agent.create" },
      input: { title: "Orchestrator", selection: { agent: "general", model: null, thinking: null } }, position: { x: 0, y: 0 },
    });
    const agentId = (agent as { objectId: string }).objectId;
    const receiver = { sessionId, id: agentId, kind: "asterism.builtin/agent" };
    await service.sessions.calls.invoke(RefreshSkills.id, {}, { signal }, null, RefreshSkills);
    const listSkills = async () => SkillList.output.parse(await service.sessions.calls.invoke(SkillList.id, { receiver }, { signal }, null, SkillList));
    const initial = await listSkills();
    for (const [name, heading] of [
      ["advisor", "# Advisor Workflow"],
      ["git-worktree", "# Git Worktree Workflow"],
      ["parallel-research", "# Parallel Research Workflow"],
      ["supervisor", "# Supervisor Workflow"],
      ["widget", "# Inline Widget Preview"],
    ] as const) {
      expect(initial.find(skill => skill.name === name)).toMatchObject({
        name, source: { id: "asterism.builtin:builtin", plugin: "asterism.builtin" },
      });
      expect(await service.sessions.calls.invoke(ReadSkillFile.id, { name, path: "SKILL.md", receiver }, { signal }, null, ReadSkillFile))
        .toMatchObject({ text: expect.stringContaining(heading) });
    }

    const overrideDir = join(root, ".agents", "skills", "git-worktree");
    mkdirSync(overrideDir, { recursive: true });
    writeFileSync(join(overrideDir, "SKILL.md"), "---\nname: git-worktree\ndescription: Custom override\n---\nProject custom workflow\n");
    await service.sessions.execute({ type: "link.set", sessionId, receiverId: agentId, resourceId: resource.id, linked: true });
    await service.sessions.calls.invoke(RefreshSkills.id, {}, { signal }, null, RefreshSkills);
    expect((await listSkills()).find(skill => skill.name === "git-worktree")).toMatchObject({
      name: "git-worktree", description: "Custom override", source: { id: realpathSync(join(root, ".agents", "skills")), plugin: "asterism.builtin" },
    });
    expect(await service.sessions.calls.invoke(ReadSkillFile.id, { name: "git-worktree", path: "SKILL.md", receiver }, { signal }, null, ReadSkillFile))
      .toMatchObject({ text: expect.stringContaining("Project custom workflow") });
  });



  it("external allowlists do not change support relationships; summaries, inspect, and calls share filtering results", async () => {
    const { resource, tools, scope } = setup();
    const capabilities = scope([resource], name => name === "list");
    expect(capabilities.describe(resource.id).map(tool => (tool as { name: string }).name)).toEqual(["list"]);
    expect(tools.match(resource).some(tool => tool.tool.name === "read")).toBe(true);
    expect(await invoke(capabilities, "resource_inspect", { resource_id: resource.id }))
      .toMatchObject({ kind: "succeeded", model: { tools: [{ name: "list" }] } });
    expect(await invoke(capabilities, "resource_call", { resource_id: resource.id, tool: "list", args: {} }))
      .toMatchObject({ kind: "succeeded" });
    expect(await invoke(capabilities, "resource_call", { resource_id: resource.id, tool: "read", args: {} }))
      .toMatchObject({ kind: "rejected", error: { code: "tool_unavailable" } });
  });

  it("inspect selects state, default, or schema view across the full available tool catalog", async () => {
    const { resource, scope } = setup();
    const capabilities = scope([resource], name => name === "list" || name === "read");
    const inspect = (args: Record<string, Json>) => invoke(capabilities, "resource_inspect", { resource_id: resource.id, ...args });
    const state = await inspect({ detail: "state" });
    expect(state).toMatchObject({ kind: "succeeded", model: { state: { exists: true } } });
    if (state.kind === "succeeded") {
      expect(state.model).not.toHaveProperty("tools");
      expect(state.model).not.toHaveProperty("guidelines");
    }
    const standard = await inspect({});
    expect(standard).toMatchObject({ kind: "succeeded", model: { tools: [{ name: "list" }, { name: "read" }] } });
    if (standard.kind === "succeeded") {
      expect(standard.model).toHaveProperty("guidelines", expect.arrayContaining([expect.any(String)]));
      const tools = (standard.model as { tools: Record<string, Json>[] }).tools;
      expect(tools[0]).toHaveProperty("description");
      expect(tools[0]).not.toHaveProperty("result");
    }
    const schema = await inspect({ detail: "schema" });
    expect(schema).toMatchObject({ kind: "succeeded", model: { tools: [{ name: "list" }, { name: "read" }] } });
    if (schema.kind === "succeeded") {
      const model = schema.model as { state?: Json; links?: Json; tools: Record<string, Json>[] };
      expect(model).not.toHaveProperty("state");
      expect(model).not.toHaveProperty("links");
      expect(model).not.toHaveProperty("guidelines");
      expect(model.tools[0]).toHaveProperty("result");
      expect(model.tools[0]).not.toHaveProperty("description");
    }
  });

  it("host listing and inspect remain available when all tools are disabled; top-level entry names do not authorize actual tools", async () => {
    const { resource, scope } = setup();
    for (const tools of [[], ["resource_call"]]) {
      const capabilities = scope([resource], name => tools.includes(name));
      expect(await invoke(capabilities, "resource_list", {})).toMatchObject({ kind: "succeeded" });
      expect(await invoke(capabilities, "resource_inspect", { resource_id: resource.id })).toMatchObject({ kind: "succeeded", model: { tools: [] } });
      expect(await invoke(capabilities, "resource_call", { resource_id: resource.id, tool: "list", args: {} }))
        .toMatchObject({ kind: "rejected", error: { code: "tool_unavailable" } });
    }
  });

  it("policy and resource identities remain fixed within requests and changes apply on the next request", async () => {
    const { resource, scope } = setup();
    const allowed = ["list"];
    const policy = (name: string) => allowed.includes(name);
    const capabilities = scope([resource], policy);
    allowed.length = 0;
    resource.data.path = "/no-longer-linked";
    expect(await invoke(capabilities, "resource_call", { resource_id: resource.id, tool: "list", args: {} }))
      .toMatchObject({ kind: "succeeded" });
    expect(scope([resource], policy).describe(resource.id)).toEqual([]);
  });

  it("cancellation after implementation selection but before execution still retains implementation identity", async () => {
    const { scope, resource } = setup();
    const controller = new AbortController();
    controller.abort();
    const results: ToolOutcome[] = [];
    await executeCoreBatch([{ callId: "cancelled", name: "resource_call",
      input: { kind: "structured" as const, value: { resource_id: resource.id, tool: "list", args: {} } } }],
    scope(), controller.signal, (_call, result) => results.push(result));
    expect(results).toMatchObject([{
      kind: "cancelled", implementation: { id: "asterism.builtin/directory.list" }, data: null,
    }]);
    expect(results[0]).not.toHaveProperty("startedAt");
  });

  it.each(["parallel", "sequential"] as const)("resource_call schedules using the actual tool's %s policy", async execution => {
    const { resource, resources } = setup();
    const order: string[] = [];
    const contract = defineImplementation({
      ...defineData("test.work", z.string().describe("The completed work ID.")), resource: Directory,
      tool: defineTool({ id: "test.tools/work", name: "work", description: "Work.", guidelines: [], argsSchema: z.strictObject({ id: z.string() }).describe("Identify the work.") }),
      targetSchema: z.null().describe("Select the whole resource."), effect: "read", execution,
    });
    const tools = new ToolRegistry([implement(contract, {
      async call(_state, _target, { id }) {
        order.push(`start:${id}`);
        await Promise.resolve();
        order.push(`end:${id}`);
        return { kind: "succeeded", data: id };
      },
    })]);
    const capabilities = new AgentCapabilities(resources, tools, [resource], () => true, toolCaller);
    const results: ToolOutcome[] = [];
    await executeCoreBatch(["a", "b"].map(id => ({ callId: id, name: "resource_call",
      input: { kind: "structured" as const, value: { resource_id: resource.id, tool: "work", args: { id } } } })), capabilities, signal, (_call, outcome) => results.push(outcome));
    expect(results.map(result => result.kind)).toEqual(["succeeded", "succeeded"]);
    expect(order).toEqual(execution === "parallel" ? ["start:a", "start:b", "end:a", "end:b"] : ["start:a", "end:a", "start:b", "end:b"]);
  });
});
