import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { z } from "zod";
import { contentRefSchema, defineAction, defineCreation, defineRecord, jsonSchema, pluginNamespace, type ResourceRef } from "@asterism-app/sdk/contracts";
import { definePlugin, implementAction, implementCreation, implementResource, type CurrentDataMigrationEntry, type PluginContext, type PluginCurrentDataStorageDeclaration } from "@asterism-app/sdk/runtime";
import { CreateAgent, defaultAgentPreset } from "@asterism-app/builtin-api/contracts";
import { CreateNote } from "../../../../packages/builtin/src/notes/contract.ts";
import builtinStorage from "../../../../packages/builtin/src/storage.ts";
import { BuiltinApplicationService as ApplicationService } from "../../../../packages/builtin/src/testing.ts";
import { openDatabase } from "./storage.ts";
import { pluginStorages } from "../storage/application.ts";
import { workspaceStorage } from "../storage/migrations/workspace.ts";
import { prepareData } from "../storage/preparation.ts";
import type { TemplateData } from "../shared/templates.ts";

const ns = pluginNamespace("test.templates");
const Item = ns.resource("item", z.codec(
  z.strictObject({ id: z.string(), type: z.literal("seed"), title: z.literal("Original seed"), file: contentRefSchema.nullable() }),
  z.strictObject({ seed: z.string(), file: contentRefSchema.nullable() }),
  { decode: value => ({ seed: value.id, file: value.file }),
    encode: value => ({ id: value.seed, type: "seed" as const, title: "Original seed" as const, file: value.file }) },
));
const State = ns.data("state", z.codec(
  z.strictObject({ savedText: z.string(), file: contentRefSchema.nullable() }),
  z.strictObject({ text: z.string(), file: contentRefSchema.nullable() }),
  { decode: value => ({ text: value.savedText, file: value.file }), encode: value => ({ savedText: value.text, file: value.file }) },
));
const View = ns.data("view", State.schema);
const Transient = ns.data("transient", z.object({ sourceObjectId: z.string() }));
const Record = defineRecord(ns.name("work"), { schema: z.string() });
const Generate = defineAction(Item, { id: ns.name("generate"), schema: z.string() });
const Create = defineCreation(Item, { id: ns.name("create"), schema: z.strictObject({
  title: z.string(), seed: z.string(), file: contentRefSchema.nullable().default(null),
}) });
const roots: string[] = [];
const apps = new Set<ApplicationService>();
afterEach(async () => {
  for (const app of apps) await app.close();
  apps.clear();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
function open(root?: string, receive = true, template: Parameters<typeof implementResource<z.infer<typeof Item.stateSchema>, z.infer<typeof View.schema>>>[2]["template"] | null = { current: [State] }) {
  if (!root) { root = mkdtempSync(join(tmpdir(), "asterism-templates-")); roots.push(root); }
  let plugin!: PluginContext;
  const definition = definePlugin({ namespace: ns, setup(context) {
    plugin = context;
    return { resources: [implementResource(Item, View, {
      records: [Record],
      template: template ?? undefined,
      links: { receive },
      creation: implementCreation(Create, { create(input, object) {
        object.commit(writer => { writer.set(State, { text: input.seed, file: input.file }); });
        return { title: input.title, data: { seed: input.seed, file: input.file } };
      } }),
      actions: [implementAction(Generate, { async execute(text, object) {
        const file = await object.content.stage(new TextEncoder().encode(text));
        object.commit(writer => { writer.set(State, { text: "attachment", file }); });
      } })],
      project: (_data, object) => object.get(State)!,
      inspect: async (_data, object) => object.get(State)!,
    })] };
  } });
  const app = new ApplicationService(root, { plugins: [definition] });
  apps.add(app);
  return { root, app, plugin };
}
async function close(app: ApplicationService) { await app.close(); apps.delete(app); }
async function save(app: ApplicationService, sessionId: string, refs: ResourceRef[]) {
  const reply = await app.sessions.execute({ type: "template.save", sessionId, title: "Reusable workbench", objectIds: refs.map(ref => ref.id), folderId: null });
  if (reply.kind !== "template.saved") throw new Error("Expected a saved template.");
  return reply.templateId;
}
async function start(app: ApplicationService, templateId: string) {
  const reply = await app.sessions.execute({ type: "template.start", templateId });
  if (reply.kind !== "accepted") throw new Error("Expected a new session.");
  return reply.sessionId;
}

it("migrates archived current data and its template copy atomically and rebinds content after a split", async () => {
  const first = open(), sourceId = first.app.sessions.tree.create("Source"), source = first.plugin.session(sourceId);
  const item = await source.create(Create, { title: "Saved item", seed: "seed" });
  await source.invoke(Generate, item, "preserved attachment");
  const file = first.plugin.object(sourceId, Item, item.id).get(State)!.file!;
  const templateId = await save(first.app, sourceId, [item]);
  await first.app.sessions.execute({ type: "archive", sessionId: sourceId });
  await close(first.app);

  const legacy = ns.name("old-state"), foreign = "test.other/state";
  const oldData = { caption: "saved caption", file, privateField: "source only" };
  const seed = openDatabase(first.root);
  try {
    seed.prepare("UPDATE session_data SET contract_id = ?, data_json = ? WHERE contract_id = ?")
      .run(legacy, JSON.stringify(oldData), State.id);
    seed.prepare("UPDATE content_roots SET root_id = ? WHERE kind = 'data' AND root_id = ?").run(legacy, State.id);
    seed.prepare("INSERT INTO session_data VALUES (?, ?, ?, ?)").run(sourceId, item.id, foreign, '"unrelated"');
    const template = JSON.parse(String(seed.prepare("SELECT data_json FROM templates WHERE id = ?").get(templateId)!.data_json)) as TemplateData;
    template.objects[0]!.current = [{ contract: legacy, data: oldData }];
    seed.prepare("UPDATE templates SET data_json = ? WHERE id = ?").run(JSON.stringify(template), templateId);
  } finally { seed.close(); }

  const storage: PluginCurrentDataStorageDeclaration = {
    kind: "current-data", id: "state", version: 2, contracts: [legacy, State.id, Transient.id],
    migrations: {
      1([old], scope): readonly CurrentDataMigrationEntry[] {
        const { caption, file, privateField } = old!.data as typeof oldData;
        return [
          { contract: State.id, data: { savedText: caption, file } },
          ...(scope === "template" ? [] : [{ contract: Transient.id, data: { sourceObjectId: privateField } }]),
        ];
      },
    },
  };
  const prepare = (declaration: PluginCurrentDataStorageDeclaration) => prepareData(first.root, {
    version: "test", paths: [{ path: "db" }], stores: [],
    discover: async () => [{ id: ns.id, stores: pluginStorages(first.root, ns.id, [declaration]) }],
  });
  const readScopes = () => {
    const db = openDatabase(first.root);
    try {
      return {
        contracts: db.prepare("SELECT contract_id FROM session_data WHERE session_id = ? ORDER BY contract_id").all(sourceId).map(row => row.contract_id),
        roots: db.prepare("SELECT root_id FROM content_roots WHERE session_id = ? AND kind = 'data'").all(sourceId).map(row => row.root_id),
      };
    } finally { db.close(); }
  };
  const failed = await prepare({ ...storage, migrations: { 1: (entries, scope) => scope === "template"
    ? [{ contract: State.id, data: { "$asterism.content": randomUUID() } }] : storage.migrations[1]!(entries, scope) } });
  expect(failed).toMatchObject({ ok: true, plugins: [{ id: ns.id, error: expect.stringContaining("cannot introduce content references") }] });
  expect(readScopes()).toEqual({ contracts: [foreign, legacy], roots: [legacy] });
  expect(pluginStorages(first.root, ns.id, [storage])[0]!.inspect()?.change).toMatchObject({ from: 1, to: 2 });

  expect(await prepare(storage)).toEqual({ ok: true, plugins: [] });
  expect(() => pluginStorages(first.root, ns.id, [])).toThrow("does not declare current-data storage state");
  expect(readScopes()).toEqual({ contracts: [foreign, State.id, Transient.id], roots: [State.id] });
  const second = open(first.root), created = await start(second.app, templateId);
  const copy = second.app.sessions.tree.workbench(created).objects[0]!;
  const reader = second.plugin.object(created, Item, copy.id);
  expect(reader.get(State)?.text).toBe("saved caption");
  expect(reader.get(Transient)).toBeNull();
  expect(new TextDecoder().decode(await reader.content.read(reader.get(State)!.file!))).toBe("preserved attachment");
});

it("adds an ordinary Tutorial template once and keeps the started session after template deletion", async () => {
  const first = open();
  const catalog = first.app.execute({ type: "workspace.read" }).templates;
  expect(catalog).toMatchObject([{ title: "Tutorial", folderId: null }]);
  expect(first.app.sessions.tree.list()).toEqual([]);
  const templateId = catalog[0]!.id;
  await close(first.app);

  const second = open(first.root);
  expect(second.app.execute({ type: "workspace.read" }).templates.map(template => template.id)).toEqual([templateId]);
  const sessionId = await start(second.app, templateId);
  const { objects, links, islands } = second.app.sessions.current(sessionId).workbench;
  const agent = objects.find(object => object.kind === "asterism.builtin/agent")!;
  const readMe = objects.find(object => object.title === "Tour Guide (Read Me)")!;
  const instructions = objects.find(object => object.title === "Tour Instructions (Agent Only)")!;
  expect(links).toEqual([{ receiverId: agent.id, resourceId: instructions.id }]);
  expect(islands.map(island => island.view)).toEqual([
    { kind: "object", objectId: readMe.id }, { kind: "object", objectId: agent.id },
  ]);
  expect(agent.presentation.data).toMatchObject({ selection: { model: null }, executionState: "empty" });
  expect(instructions.presentation.data).toMatchObject({ text: expect.stringContaining("Release Brief") });
  await second.app.sessions.execute({ type: "template.delete", templateId });
  await close(second.app);

  const third = open(first.root);
  expect(third.app.execute({ type: "workspace.read" }).templates).toEqual([]);
  expect(third.app.sessions.current(sessionId).workbench.links).toEqual(links);
});

// Creation records omit note bodies and agent selections; copying only creation data loses values, while copying sessions includes history.
// Templates use current object values at save time, with independent new identities and links while preserving selected subgraphs and layout.
it("saves declared reusable data and selected relationships; reuse excludes undeclared current data and history", async () => {
  const { app, plugin } = open();
  const sessionId = app.sessions.tree.create("Source");
  const session = plugin.session(sessionId);
  const a = await session.create(Create, { title: "A", seed: "seed", file: null });
  const b = await session.create(Create, { title: "B", seed: "other", file: null });
  const excluded = await session.create(Create, { title: "Excluded", seed: "", file: null });
  const note = await session.create(CreateNote, { title: "Checklist", content: "- [ ] Review" });
  const agent = await session.create(CreateAgent, { title: "Source agent", selection: { agent: defaultAgentPreset, model: null, thinking: null } });
  session.link(a, b); session.link(b, a); session.link(a, excluded); session.link(agent, note);
  plugin.object(sessionId, Item, a.id).commit(writer => {
    writer.set(State, { text: "saved content", file: null });
    writer.set(Transient, { sourceObjectId: b.id });
    writer.append(Record, "Source work history");
  });
  await app.sessions.execute({ type: "view.set", sessionId, objectId: a.id,
    position: { x: -900, y: 1100 }, size: { width: 600, height: 400 }, collapsed: true });
  await app.sessions.execute({ type: "view.set", sessionId, objectId: b.id, hidden: true });
  const templateId = await save(app, sessionId, [a, b, note, agent]);
  plugin.object(sessionId, Item, a.id).commit(writer => { writer.set(State, { text: "later source content", file: null }); });
  const created = await start(app, templateId);
  const again = await start(app, templateId);
  const data = app.sessions.current(created);
  const objects = data.workbench.objects;
  const newA = objects.find(object => object.title === "A")!;
  const newB = objects.find(object => object.title === "B")!;
  const newNote = objects.find(object => object.title === "Checklist")!;
  const newAgent = objects.find(object => object.kind === agent.kind)!;
  expect(data.title).toBe("Reusable workbench");
  expect(objects.slice(0, 3).map(object => object.title)).toEqual(["A", "B", "Checklist"]);
  expect(newAgent.title).not.toBe("Source agent");
  expect(new Set([...objects.map(object => object.id), ...app.sessions.current(again).workbench.objects.map(object => object.id),
    a.id, b.id, note.id, agent.id]).size).toBe(12);
  expect(plugin.object(created, Item, newA.id).get(State)).toEqual({ text: "saved content", file: null });
  expect(plugin.object(created, Item, newA.id).get(Transient)).toBeNull();
  expect(plugin.object(sessionId, Item, a.id).get(Transient)).toEqual({ sourceObjectId: b.id });
  expect(newNote.presentation.data).toEqual({ text: "- [ ] Review" });
  expect(newAgent.presentation.data).toMatchObject({ selection: { agent: defaultAgentPreset, model: null, thinking: null }, executionState: "empty" });
  expect(data.workbench.links).toEqual([
    { receiverId: newA.id, resourceId: newB.id }, { receiverId: newB.id, resourceId: newA.id },
    { receiverId: newAgent.id, resourceId: newNote.id },
  ]);
  expect(data.workbench.views.find(view => view.objectId === newA.id)).toMatchObject({
    position: { x: -900, y: 1100 }, size: { width: 600, height: 400 }, collapsed: true,
  });
  expect(data.workbench.views.find(view => view.objectId === newB.id)?.hidden).toBe(true);
  expect(data.nodes.map(node => node.contract)).toEqual([
    "resource_created", "resource_created", "resource_created", "resource_created",
    "resource_attached", "resource_attached", "resource_attached",
  ]);
  const seed = app.sessions.tree.workbench(created).objects.find(object => object.id === newA.id)!;
  expect(seed.data).toEqual({ id: "seed", type: "seed", title: "Original seed", file: null });
  expect(plugin.session(created).snapshot().resources.get(Item, newA.id)).toMatchObject({
    status: "known", resource: { data: { seed: "seed", file: null } },
  });
  plugin.object(created, Item, newA.id).commit(writer => { writer.set(State, { text: "new work", file: null }); });
  expect(plugin.object(sessionId, Item, a.id).get(State)?.text).toBe("later source content");
  expect(app.execute({ type: "workspace.read" }).templates[0]?.objects.map(object => object.title)).toEqual(["A", "B", "Checklist", undefined]);
});

// Only selected object islands belong to a reusable layout; resource locations and their editor state do not.
it("copies selected object islands in strip order with saved widths and remaps focus to the new island", async () => {
  const first = open();
  const sessionId = first.app.sessions.tree.create("Source");
  const session = first.plugin.session(sessionId);
  const a = await session.create(Create, { title: "A", seed: "a" });
  const b = await session.create(Create, { title: "B", seed: "b" });
  const closed = await session.create(Create, { title: "Closed", seed: "closed" });
  const excluded = await session.create(Create, { title: "Excluded", seed: "excluded" });
  await first.app.sessions.execute({ type: "islands.set", sessionId, focusedIslandId: "object-a", canvasVisible: false, islands: [
    { id: "object-b", owner: "main-view", size: 960, view: { kind: "object", objectId: b.id } },
    { id: "editor", owner: "object-b", size: 1200, view: { kind: "resource", resourceId: b.id, location: "document.md" } },
    { id: "excluded", owner: "main-view", size: 480, view: { kind: "object", objectId: excluded.id } },
    { id: "object-a", owner: "main-view", size: null, view: { kind: "object", objectId: a.id } },
  ] });
  const templateId = await save(first.app, sessionId, [a, b, closed]);
  // Later changes and a restart must not change the template's captured arrangement.
  await first.app.sessions.execute({ type: "islands.set", sessionId, islands: [], focusedIslandId: null, canvasVisible: true });
  await close(first.app);
  const second = open(first.root);
  const created = await start(second.app, templateId);
  const workbench = second.app.sessions.current(created).workbench;
  const newA = workbench.objects.find(object => object.title === "A")!;
  const newB = workbench.objects.find(object => object.title === "B")!;
  expect(workbench.islands).toEqual([
    { id: `object:${newB.id}`, owner: null, size: 960, view: { kind: "object", objectId: newB.id } },
    { id: `object:${newA.id}`, owner: null, size: null, view: { kind: "object", objectId: newA.id } },
  ]);
  expect(workbench.focusedIslandId).toBe(`object:${newA.id}`);
  expect(workbench.canvasVisible).toBe(false);
  expect(newA.id).not.toBe(a.id);
  expect(newB.id).not.toBe(b.id);
  await close(second.app);
  const third = open(first.root);
  expect(third.app.sessions.current(created).workbench).toMatchObject({
    islands: workbench.islands, focusedIslandId: workbench.focusedIslandId, canvasVisible: false,
  });
});

it.each(["excluded", "editor"])("starts at the canvas when the focused %s island is not copied", async focusedIslandId => {
  const { app, plugin } = open();
  const sessionId = app.sessions.tree.create("Source");
  const session = plugin.session(sessionId);
  const included = await session.create(Create, { title: "Included", seed: "included" });
  const excluded = await session.create(Create, { title: "Excluded", seed: "excluded" });
  await app.sessions.execute({ type: "islands.set", sessionId, focusedIslandId, islands: [
    { id: "included", owner: null, size: null, view: { kind: "object", objectId: included.id } },
    { id: "excluded", owner: null, size: null, view: { kind: "object", objectId: excluded.id } },
    { id: "editor", owner: "included", size: null, view: { kind: "resource", resourceId: included.id, location: "document.md" } },
  ] });
  const templateId = await save(app, sessionId, [included]);
  const created = await start(app, templateId);
  expect(app.sessions.current(created).workbench.focusedIslandId).toBeNull();
});

it.each([true, false])("starts legacy templates at the canvas after migration (saved islands: %s)", async hasIslands => {
  const first = open();
  const sessionId = first.app.sessions.tree.create("Source");
  const item = await first.plugin.session(sessionId).create(Create, { title: "A", seed: "a" });
  await first.app.sessions.execute({ type: "islands.set", sessionId, focusedIslandId: null, islands: [
    { id: "object-a", owner: null, size: 900, view: { kind: "object", objectId: item.id } },
  ] });
  const templateId = await save(first.app, sessionId, [item]);
  await close(first.app);
  const db = openDatabase(first.root);
  try {
    db.exec(`UPDATE templates SET data_json = json_remove(data_json, '$.focusedObjectId', '$.canvasVisible');
      ALTER TABLE workbench_islands DROP COLUMN canvas_visible;
      ALTER TABLE plugin_record_versions DROP COLUMN contracts_json;
      ALTER TABLE plugin_current_data_versions DROP COLUMN contracts_json;
      DROP TABLE plugin_resource_state_versions;
      PRAGMA user_version = 38;`);
    if (!hasIslands) db.prepare("UPDATE templates SET data_json = json_remove(data_json, '$.islands') WHERE id = ?").run(templateId);
  } finally { db.close(); }
  workspaceStorage(first.root).inspect()!.apply();
  for (const store of pluginStorages(first.root, "asterism.builtin", builtinStorage)) store.inspect()?.apply();
  const second = open(first.root);
  const created = await start(second.app, templateId);
  const workbench = second.app.sessions.current(created).workbench;
  expect(workbench.focusedIslandId).toBeNull();
  expect(workbench.islands.map(island => island.size)).toEqual(hasIslands ? [900] : []);
});

it("persists template renames for future conversations while preserving existing conversations and saved data", async () => {
  const first = open();
  const sourceId = first.app.sessions.tree.create("Source");
  const item = await first.plugin.session(sourceId).create(Create, { title: "Checklist", seed: "saved content" });
  const templateId = await save(first.app, sourceId, [item]);
  const existingId = await start(first.app, templateId);
  await first.app.sessions.execute({ type: "template.rename", templateId, title: "  Project setup  " });
  expect(first.app.execute({ type: "workspace.read" }).templates[0]?.title).toBe("Project setup");
  await close(first.app);

  const second = open(first.root);
  expect(second.app.execute({ type: "workspace.read" }).templates[0]?.title).toBe("Project setup");
  expect(second.app.sessions.current(existingId).title).toBe("Reusable workbench");
  expect(second.app.sessions.current(sourceId).title).toBe("Source");
  const createdId = await start(second.app, templateId);
  const created = second.app.sessions.current(createdId);
  expect(created.title).toBe("Project setup");
  expect(created.workbench.objects.map(object => object.title)).toEqual(["Checklist"]);
  expect(second.plugin.object(createdId, Item, created.workbench.objects[0]!.id).get(State))
    .toEqual({ text: "saved content", file: null });

  await second.app.sessions.execute({ type: "template.delete", templateId });
  await expect(second.app.sessions.execute({ type: "template.rename", templateId, title: "Missing" }))
    .rejects.toMatchObject({ code: "not_found" });
});

// The use time orders the Home catalog; only a completed start of that template may set it.
it("records the latest start time per template and keeps it across restarts", async () => {
  const first = open();
  const sourceId = first.app.sessions.tree.create("Source");
  const item = await first.plugin.session(sourceId).create(Create, { title: "Item", seed: "seed" });
  const used = await save(first.app, sourceId, [item]), unused = await save(first.app, sourceId, [item]);
  const lastUsed = (app: ApplicationService, id: string) =>
    app.execute({ type: "workspace.read" }).templates.find(template => template.id === id)!.lastUsedAt;
  expect(lastUsed(first.app, used)).toBeNull();
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(Date.parse("2026-11-01T00:00:00.000Z"));
    await start(first.app, used);
    vi.setSystemTime(Date.parse("2026-11-02T00:00:00.000Z"));
    await start(first.app, used);
  } finally { vi.useRealTimers(); }
  await close(first.app);
  const second = open(first.root);
  expect(lastUsed(second.app, used)).toBe("2026-11-02T00:00:00.000Z");
  expect(lastUsed(second.app, unused)).toBeNull();
});

// Replacement writes a new snapshot under the same catalog identity, not a merge or an update to earlier instances.
it("replaces a template snapshot while preserving its metadata, same-name neighbors, and existing sessions", async () => {
  const first = open();
  const sourceId = first.app.sessions.tree.create("Original source");
  const source = first.plugin.session(sourceId);
  const old = await source.create(Create, { title: "Old", seed: "old" });
  const templateId = await save(first.app, sourceId, [old]);
  const neighborId = await save(first.app, sourceId, [old]);
  const folderId = randomUUID();
  first.app.execute({ type: "folder.create", id: folderId, name: "Projects", color: "blue" });
  first.app.execute({ type: "template.move", templateId, folderId });
  const existingId = await start(first.app, templateId);
  const before = first.app.execute({ type: "workspace.read" }).templates;
  const original = before.find(template => template.id === templateId)!;

  const replacementId = first.app.sessions.tree.create("Different source");
  const replacement = first.plugin.session(replacementId);
  const a = await replacement.create(Create, { title: "New A", seed: "new a" });
  const b = await replacement.create(Create, { title: "New B", seed: "new b" });
  const excluded = await replacement.create(Create, { title: "Excluded", seed: "excluded" });
  replacement.link(a, b); replacement.link(a, excluded);
  await first.app.sessions.execute({ type: "view.set", sessionId: replacementId, objectId: a.id,
    position: { x: 320, y: 640 }, collapsed: true });
  await first.app.sessions.execute({ type: "islands.set", sessionId: replacementId, focusedIslandId: "new-b", islands: [
    { id: "new-b", owner: null, size: 800, view: { kind: "object", objectId: b.id } },
  ] });
  await first.app.sessions.execute({ type: "template.replace", templateId, sessionId: replacementId, objectIds: [a.id, b.id] });
  const after = first.app.execute({ type: "workspace.read" }).templates;
  expect(after).toHaveLength(before.length);
  expect(after.find(template => template.id === templateId)).toEqual({ ...original, objects: [
    { id: a.id, kind: a.kind, title: "New A" }, { id: b.id, kind: b.kind, title: "New B" },
  ] });
  expect(after.find(template => template.id === neighborId)).toEqual(before.find(template => template.id === neighborId));
  await close(first.app);

  const second = open(first.root);
  const createdId = await start(second.app, templateId);
  const created = second.app.sessions.current(createdId);
  expect(created.title).toBe("Reusable workbench");
  expect(second.app.execute({ type: "workspace.read" }).sessions.find(session => session.id === createdId)?.folder_id).toBe(folderId);
  expect(created.workbench.objects.map(object => object.title)).toEqual(["New A", "New B"]);
  const [newA, newB] = created.workbench.objects;
  expect(second.plugin.object(createdId, Item, newA!.id).get(State)).toEqual({ text: "new a", file: null });
  expect(created.workbench.links).toEqual([{ receiverId: newA!.id, resourceId: newB!.id }]);
  expect(created.workbench.views.find(view => view.objectId === newA!.id)).toMatchObject({ position: { x: 320, y: 640 }, collapsed: true });
  expect(created.workbench.islands).toEqual([
    { id: `object:${newB!.id}`, owner: null, size: 800, view: { kind: "object", objectId: newB!.id } },
  ]);
  expect(created.workbench.focusedIslandId).toBe(`object:${newB!.id}`);
  const existing = second.app.sessions.current(existingId).workbench.objects;
  expect(existing.map(object => object.title)).toEqual(["Old"]);
  expect(second.plugin.object(existingId, Item, existing[0]!.id).get(State)).toEqual({ text: "old", file: null });
});

it("replaces attachment roots, retaining reused files and releasing superseded files", async () => {
  const first = open();
  const sourceId = first.app.sessions.tree.create("Source");
  const source = first.plugin.session(sourceId);
  const item = await source.create(Create, { title: "File", seed: "" });
  const object = first.plugin.object(sourceId, Item, item.id);
  await source.invoke(Generate, item, "old attachment");
  const oldFile = object.get(State)!.file!;
  const templateId = await save(first.app, sourceId, [item]);
  await source.invoke(Generate, item, "replacement attachment");
  const newFile = object.get(State)!.file!;
  for (let i = 0; i < 2; i++)
    await first.app.sessions.execute({ type: "template.replace", templateId, sessionId: sourceId, objectIds: [item.id] });
  await close(first.app);
  const db = openDatabase(first.root);
  try { db.prepare("DELETE FROM sessions WHERE id = ?").run(sourceId); } finally { db.close(); }

  const second = open(first.root);
  const createdId = await start(second.app, templateId);
  const copied = second.app.sessions.current(createdId).workbench.objects[0]!;
  const reader = second.plugin.object(createdId, Item, copied.id);
  expect(reader.get(State)!.file).toEqual(newFile);
  expect(new TextDecoder().decode(await reader.content.read(newFile))).toBe("replacement attachment");
  const stored = openDatabase(first.root);
  try {
    expect(stored.prepare("SELECT 1 FROM contents WHERE id = ?").get(oldFile["$asterism.content"])).toBeUndefined();
  } finally { stored.close(); }
});

// An unauthorized file fails while binding content, after the snapshot update and old-root release have begun.
it("rolls back both snapshot and attachment roots when replacement content cannot be bound", async () => {
  const first = open();
  const sourceId = first.app.sessions.tree.create("Source");
  const source = first.plugin.session(sourceId);
  const original = await source.create(Create, { title: "Original", seed: "" });
  await source.invoke(Generate, original, "original attachment");
  const originalFile = first.plugin.object(sourceId, Item, original.id).get(State)!.file!;
  const templateId = await save(first.app, sourceId, [original]);
  const candidate = await source.create(Create, { title: "Candidate", seed: "" });
  const privateItem = await source.create(Create, { title: "Private", seed: "" });
  await source.invoke(Generate, privateItem, "private attachment");
  const foreignFile = first.plugin.object(sourceId, Item, privateItem.id).get(State)!.file!;
  const before = first.app.execute({ type: "workspace.read" }).templates;
  const db = openDatabase(first.root);
  try {
    db.prepare("UPDATE session_data SET data_json = ? WHERE session_id = ? AND object_id = ? AND contract_id = ?")
      .run(JSON.stringify({ savedText: "invalid ownership", file: foreignFile }), sourceId, candidate.id, State.id);
  } finally { db.close(); }
  await expect(first.app.sessions.execute({ type: "template.replace", templateId, sessionId: sourceId, objectIds: [candidate.id] }))
    .rejects.toThrow("does not belong");
  expect(first.app.execute({ type: "workspace.read" }).templates).toEqual(before);
  await close(first.app);
  const cleanup = openDatabase(first.root);
  try { cleanup.prepare("DELETE FROM sessions WHERE id = ?").run(sourceId); } finally { cleanup.close(); }
  const second = open(first.root);
  const createdId = await start(second.app, templateId);
  const copied = second.app.sessions.current(createdId).workbench.objects[0]!;
  expect(copied.title).toBe("Original");
  const reader = second.plugin.object(createdId, Item, copied.id);
  expect(new TextDecoder().decode(await reader.content.read(originalFile))).toBe("original attachment");
});

it("rejects replacement of a deleted template without creating another template", async () => {
  const { app, plugin } = open();
  const initial = app.execute({ type: "workspace.read" }).templates;
  const sourceId = app.sessions.tree.create("Source");
  const item = await plugin.session(sourceId).create(Create, { title: "Item", seed: "seed" });
  const templateId = await save(app, sourceId, [item]);
  await app.sessions.execute({ type: "template.delete", templateId });
  await expect(app.sessions.execute({ type: "template.replace", templateId, sessionId: sourceId, objectIds: [item.id] }))
    .rejects.toMatchObject({ code: "not_found" });
  expect(app.execute({ type: "workspace.read" }).templates).toEqual(initial);
});

it("omits generated titles from storage and previews and generates each instance title only when starting", async () => {
  const createTitle = vi.fn<() => string>()
    .mockReturnValueOnce("Cedar").mockReturnValueOnce("Birch")
    .mockReturnValueOnce("Maple").mockReturnValueOnce("Willow");
  const { root, app, plugin } = open(undefined, true, { current: [State], createTitle });
  const sessionId = app.sessions.tree.create("Source");
  const session = plugin.session(sessionId);
  const a = await session.create(Create, { title: "Original A", seed: "a" });
  const b = await session.create(Create, { title: "Original B", seed: "b" });
  const templateId = await save(app, sessionId, [a, b]);
  const db = openDatabase(root);
  try {
    const row = db.prepare("SELECT data_json FROM templates WHERE id = ?").get(templateId) as { data_json: string };
    const saved = JSON.parse(row.data_json);
    for (const object of saved.objects) expect(object).not.toHaveProperty("title");
  } finally { db.close(); }
  expect(app.execute({ type: "workspace.read" }).templates[0]?.objects).toEqual([
    { id: a.id, kind: Item.kind }, { id: b.id, kind: Item.kind },
  ]);
  expect(createTitle).not.toHaveBeenCalled();
  const first = await start(app, templateId);
  const second = await start(app, templateId);
  expect(app.sessions.current(first).workbench.objects.map(object => object.title)).toEqual(["Cedar", "Birch"]);
  expect(app.sessions.current(second).workbench.objects.map(object => object.title)).toEqual(["Maple", "Willow"]);
  expect(createTitle).toHaveBeenCalledTimes(4);
  expect(app.sessions.current(sessionId).workbench.objects.map(object => object.title)).toEqual(["Original A", "Original B"]);
});

it("uses the installed title generator for templates saved with a title", async () => {
  const first = open();
  const sessionId = first.app.sessions.tree.create("Source");
  const item = await first.plugin.session(sessionId).create(Create, { title: "Saved title", seed: "seed" });
  const templateId = await save(first.app, sessionId, [item]);
  await close(first.app);
  const createTitle = vi.fn(() => "Fresh title");
  const second = open(first.root, true, { current: [State], createTitle });
  expect(second.app.execute({ type: "workspace.read" }).templates[0]?.objects).toEqual([{ id: item.id, kind: Item.kind }]);
  expect(createTitle).not.toHaveBeenCalled();
  const created = await start(second.app, templateId);
  expect(second.app.sessions.current(created).workbench.objects[0]?.title).toBe("Fresh title");
});

it("rejects a template with no saved title when its resource withdraws title generation", async () => {
  const first = open(undefined, true, { current: [State], createTitle: () => "Generated" });
  const sessionId = first.app.sessions.tree.create("Source");
  const item = await first.plugin.session(sessionId).create(Create, { title: "Source", seed: "seed" });
  const templateId = await save(first.app, sessionId, [item]);
  await close(first.app);
  const second = open(first.root);
  await expect(start(second.app, templateId)).rejects.toThrow("no saved title or title generator");
  expect(second.app.sessions.tree.list().map(session => session.id)).toEqual([sessionId]);
});

// Templates retain files outside source sessions; record/current-data roots alone would allow startup reclamation to delete content after source-session deletion.
it("templates retain files after source-session deletion and restart and can be independently deleted once new sessions take over content roots", async () => {
  const first = open();
  const initial = first.app.execute({ type: "workspace.read" }).templates;
  const sourceId = first.app.sessions.tree.create("Source");
  const source = await first.plugin.session(sourceId).create(Create, { title: "File", seed: "", file: null });
  const object = first.plugin.object(sourceId, Item, source.id);
  await first.plugin.session(sourceId).invoke(Generate, source, "retained bytes");
  const file = object.get(State)!.file!;
  // The same file is also another object's creation data, covering handoff between both persistent root kinds.
  const seed = await first.plugin.session(sourceId).create(Create, { title: "Seed", seed: "", file }, { content: object.content });
  const templateId = await save(first.app, sourceId, [source, seed]);
  await close(first.app);
  const db = openDatabase(first.root);
  try { db.prepare("DELETE FROM sessions WHERE id = ?").run(sourceId); } finally { db.close(); }
  const second = open(first.root);
  const sessionId = await start(second.app, templateId);
  const copied = second.app.sessions.tree.workbench(sessionId).objects;
  await second.app.sessions.execute({ type: "template.delete", templateId });
  second.app.sessions.content.collect();
  for (const resource of copied) {
    const reader = second.plugin.object(sessionId, Item, resource.id);
    expect(new TextDecoder().decode(await reader.content.read(reader.get(State)!.file!))).toBe("retained bytes");
  }
  expect(copied.find(resource => resource.title === "Seed")?.data).toMatchObject({ file });
  await close(second.app);
  const third = open(first.root);
  const reader = third.plugin.object(sessionId, Item, copied[0]!.id);
  expect(new TextDecoder().decode(await reader.content.read(file))).toBe("retained bytes");
  expect(third.app.execute({ type: "workspace.read" }).templates).toEqual(initial);
});

// Host rename and template identity replacement must leave plugin fields intact. Null must not become an empty object;
// arrays and scalars must survive the same persistence path without spreading their properties into host metadata.
it.each([
  { shape: "colliding fields", value: { id: "ISSUE-42", type: "bug", title: "Fix login", data: "Business data" } },
  { shape: "null", value: null },
  { shape: "array", value: ["first", { id: "external-child" }] },
  { shape: "scalar", value: "external-document" },
])("preserves $shape across resource history, rename, and template copies", async ({ value }) => {
  const root = mkdtempSync(join(tmpdir(), "asterism-resource-state-")); roots.push(root);
  const Raw = ns.resource("raw", jsonSchema);
  const CreateRaw = defineCreation(Raw, { id: ns.name("create-raw"), schema: jsonSchema });
  const RawView = ns.data("raw-view", jsonSchema);
  let plugin!: PluginContext;
  const app = new ApplicationService(root, { plugins: [definePlugin({ namespace: ns, setup(context) {
    plugin = context;
    return { resources: [implementResource(Raw, RawView, {
      template: { current: [] },
      creation: implementCreation(CreateRaw, { create: data => ({ title: "Card", data }) }),
      project: data => data, inspect: async data => data,
    })] };
  } })] });
  apps.add(app);
  const sessionId = app.sessions.tree.create("Source");
  const session = plugin.session(sessionId);
  const original = await session.create(CreateRaw, value);
  const historical = session.snapshot();
  const creation = app.sessions.tree.nodes(sessionId)[0]!;
  expect(creation.data).toEqual({ id: original.id, type: Raw.kind, title: "Card", data: value });
  expect(app.sessions.tree.resourceRef(original.id)).toEqual({ sessionId, id: original.id, kind: Raw.kind });
  await app.sessions.execute({ type: "object.rename", sessionId, objectId: original.id, title: "Renamed card" });
  expect(historical.resources.get(Raw, original.id)).toMatchObject({
    status: "known", resource: { title: "Card", data: value },
  });
  expect(session.snapshot().resources.get(Raw, original.id)).toMatchObject({
    status: "known", resource: { title: "Renamed card", data: value },
  });
  const copiedId = await start(app, await save(app, sessionId, [original]));
  const [copied] = app.sessions.tree.workbench(copiedId).objects;
  expect(copied!.id).not.toBe(original.id);
  expect(copied).toEqual({ id: copied!.id, kind: Raw.kind, title: "Renamed card", data: value });
  expect(plugin.session(copiedId).snapshot().resources.get(Raw, copied!.id)).toMatchObject({
    status: "known", resource: { ref: { sessionId: copiedId, id: copied!.id, kind: Raw.kind }, title: "Renamed card", data: value },
  });
  expect(app.sessions.tree.nodes(sessionId)[0]).toEqual(creation);
});

// Unsupported resources must be excluded from the picker and rejected at the write boundary, including mixed selections.
it("requires explicit template support before saving", async () => {
  const { app, plugin } = open(undefined, true, null);
  const initial = app.execute({ type: "workspace.read" }).templates;
  const sessionId = app.sessions.tree.create("Source");
  const session = plugin.session(sessionId);
  const item = await session.create(Create, { title: "External instance", seed: "external-id", file: null });
  const note = await session.create(CreateNote, { title: "Reusable", content: "Content" });
  expect(await app.sessions.execute({ type: "template.source", sessionId })).toEqual({
    kind: "template.source", objects: [{ id: note.id, kind: note.kind, title: note.title }],
  });
  await expect(save(app, sessionId, [note, item])).rejects.toThrow("does not support templates");
  expect(app.execute({ type: "workspace.read" }).templates).toEqual(initial);
});

// New policy and schema declarations govern instantiation; saved entries cannot bypass withdrawal or quietly disappear.
it.each(["withdrawn", "removed-data", "invalid-data"] as const)("rejects %s before creating a session", async mode => {
  const first = open();
  const sessionId = first.app.sessions.tree.create("Source");
  const item = await first.plugin.session(sessionId).create(Create, { title: "Source", seed: "seed", file: null });
  const templateId = await save(first.app, sessionId, [item]);
  const before = first.app.execute({ type: "workspace.read" }).templates.map(item => item.id);
  await close(first.app);
  const template = mode === "withdrawn" ? null : { current: mode === "removed-data" ? [] : [ns.data("state", z.number())] };
  const second = open(first.root, true, template);
  await expect(start(second.app, templateId)).rejects.toThrow(mode === "withdrawn" ? "does not support templates" : "invalid");
  expect(second.app.sessions.tree.list().map(session => session.id)).toEqual([sessionId]);
  expect(second.app.execute({ type: "workspace.read" }).templates.map(item => item.id)).toEqual(before);
});

// Plugin updates may withdraw link reception; link failures after object writes must still roll back the entire template creation.
it("link failures leave no partial sessions and templates remain readable", async () => {
  const first = open();
  const sessionId = first.app.sessions.tree.create("Source");
  const session = first.plugin.session(sessionId);
  const a = await session.create(Create, { title: "A", seed: "", file: null });
  const b = await session.create(Create, { title: "B", seed: "", file: null });
  session.link(a, b);
  const templateId = await save(first.app, sessionId, [a, b]);
  const before = first.app.execute({ type: "workspace.read" }).templates;
  await close(first.app);
  const second = open(first.root, false);
  await expect(start(second.app, templateId)).rejects.toThrow("receiver that supports links");
  expect(second.app.sessions.tree.list().map(session => session.id)).toEqual([sessionId]);
  expect(second.app.execute({ type: "workspace.read" }).templates).toEqual(before);
});

// Save against the current path at processing time; removed objects cannot reappear in templates from history or leftover session_data.
it("rejects saving selected objects that have left the current path", async () => {
  const { app, plugin } = open();
  const initial = app.execute({ type: "workspace.read" }).templates;
  const sessionId = app.sessions.tree.create("Source");
  const session = plugin.session(sessionId);
  const object = await session.create(Create, { title: "Gone", seed: "old data", file: null });
  session.remove(object);
  await expect(save(app, sessionId, [object])).rejects.toThrow("no longer present");
  expect(app.execute({ type: "workspace.read" }).templates).toEqual(initial);
});

it("captures template creation state from the active timeline path and encodes it through the resource schema", async () => {
  const { app, plugin } = open(undefined, true, {
    current: [],
    capture(data, object) {
      const latest = object.session.snapshot().records.last(Record, { scope: "timeline", source: object.ref.id });
      return { ...data, seed: latest?.status === "known" ? latest.data : data.seed };
    },
  });
  const sessionId = app.sessions.tree.create("Timeline Source");
  const item = await plugin.session(sessionId).create(Create, { title: "Derived", seed: "v1" });
  const object = plugin.object(sessionId, Item, item.id);
  object.commit(writer => { writer.append(Record, "v2"); });
  const atV2 = app.sessions.tree.cursor(sessionId)!;
  object.commit(writer => { writer.append(Record, "v3"); });
  await app.sessions.execute({ type: "select", sessionId, nodeId: atV2 });

  const templateId = await save(app, sessionId, [item]);
  const startedId = await start(app, templateId);
  const created = plugin.session(startedId).snapshot().resources.all().find(resource => resource.ref.kind === Item.kind)!;
  expect(Item.stateSchema.parse(created.data)).toEqual({ seed: "v2", file: null });
});
