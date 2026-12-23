import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { defineCreation, defineRecord, pluginNamespace, type Json, type ResourceRef, type SessionRecord } from "@asterism-app/sdk/contracts";
import { definePlugin, implementCreation, implementResource, type PluginContext, type SessionExecutor } from "@asterism-app/sdk/runtime";
import { recordRenderer } from "@asterism-app/sdk/renderer";
import { CreateAgent } from "@asterism-app/builtin-api/contracts";
import { CreateSessionManager, SessionReadRecordsResult, SessionSearchResult } from "../../../../packages/builtin/src/sessions/contract.ts";
import { BuiltinApplicationService as ApplicationService } from "../../../../packages/builtin/src/testing.ts";
import * as runtimeModules from "../plugins/loader.ts";
import { AgentCapabilities } from "../execution/capabilities.ts";
import type { ModelAdapter } from "../model/contract.ts";

const testNs = pluginNamespace("test.sessions");
const PrimaryNote = defineRecord(testNs.name("primary-note"), {
  preview: "primary",
  schema: z.strictObject({ text: z.string() }),
});
const DynamicEntry = defineRecord(testNs.name("dynamic-entry"), {
  preview: data => data.kind === "answer" ? "primary" : data.kind === "thought" ? "omit" : "detail",
  schema: z.strictObject({ kind: z.enum(["answer", "thought", "step"]), body: z.string() }),
});
const GuardedResource = testNs.resource("guarded", z.strictObject({}));
const GuardedView = testNs.data("guarded.card", z.strictObject({}));
const CreateGuarded = defineCreation(GuardedResource, {
  id: testNs.name("guarded.create"),
  schema: z.strictObject({}),
});

const roots: string[] = [];
const apps: ApplicationService[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.close();
  vi.restoreAllMocks();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function setup() {
  const root = mkdtempSync(join(tmpdir(), "asterism-session-mgr-"));
  roots.push(root);
  let plugin!: PluginContext;
  let modules!: ReturnType<typeof runtimeModules.loadPlugins>;
  let attachedCount = 0;
  const warnedSessions = new Set<string>();

  const original = runtimeModules.loadPlugins;
  const capture = vi.spyOn(runtimeModules, "loadPlugins").mockImplementation((...args) => {
    modules = original(...args);
    return modules;
  });
  const adapter: ModelAdapter = {
    format: () => "test/1",
    validate() {},
    prepare: () => ({ async *stream() { yield { type: "finish", reason: "stop", usage: null }; } }),
  };

  const testPlugin = definePlugin({
    namespace: testNs,
    setup(context) {
      plugin = context;
      return {
        records: [PrimaryNote, DynamicEntry],
        resources: [implementResource(GuardedResource, GuardedView, {
          records: [],
          creation: implementCreation(CreateGuarded, { create: () => ({ title: "Guarded", data: {} }) }),
          project: () => ({}),
          inspect: async () => ({}),
          attach(_data, _object, _lifetime) { attachedCount++; },
          disposalWarnings() {
            const warnings = [];
            for (const sessionId of warnedSessions) {
              const objects = app.sessions.tree.workbench(sessionId).objects.filter(item => item.kind === GuardedResource.kind);
              for (const object of objects) {
                warnings.push({
                  resource: { sessionId, id: object.id, kind: object.kind },
                  warning: "Active guarded process will be terminated.",
                });
              }
            }
            return warnings;
          },
        })],
      };
    },
  });

  const app = new ApplicationService(root, { adapterFactory: () => adapter, plugins: [testPlugin] });
  apps.push(app);
  capture.mockRestore();

  const createSession = (title: string): { id: string; executor: SessionExecutor } => {
    const id = app.sessions.tree.create(title);
    return { id, executor: plugin.session(id) };
  };

  const setupCallerWithManager = async (session: SessionExecutor) => {
    const agent = await session.create(CreateAgent, { title: "Manager Agent", selection: { agent: "general", model: null, thinking: null } });
    const manager = await session.create(CreateSessionManager, {}, { linkTo: agent });
    const state = app.sessions.tree.workbench(session.id);
    const linked = new Set(state.links.filter(link => link.receiverId === agent.id).map(link => link.resourceId));
    const capabilities = new AgentCapabilities(
      modules.resources,
      modules.tools,
      state.objects.filter(object => linked.has(object.id)),
      () => true,
      { ref: { sessionId: session.id, id: agent.id, kind: agent.kind }, title: "Manager Agent" },
    );
    return { agent, manager, capabilities };
  };

  const call = async (capabilities: AgentCapabilities, manager: ResourceRef, name: string, target: Json = null, args: Json = {}) => {
    const prepared = capabilities.resolve(manager.id, name, target, args);
    return "execute" in prepared ? prepared.execute(new AbortController().signal) : prepared;
  };

  return {
    app, plugin, createSession, setupCallerWithManager, call, warnedSessions,
    getAttachedCount: () => attachedCount,
  };
}

describe("RecordContract shared preview priority", () => {
  it("resolves contract preview priority through recordRenderer", () => {
    const sample = (kind: "answer" | "thought" | "step"): SessionRecord => ({
      id: "r1", sessionId: "s1", parentId: null, sequence: 1, createdAt: "2026-01-01T00:00:00.000Z",
      contract: { id: DynamicEntry.id }, source: null, context: null, data: { kind, body: "hello" },
    });
    const ctx = {
      resourceTitle: () => "R", resourceLabel: () => "R", toolLabel: () => null,
      text: (v: unknown) => String(v), describe: () => null,
    };
    const renderer = recordRenderer(DynamicEntry, { title: () => "Entry" });
    expect(renderer.resolve(sample("answer"), ctx)?.preview).toBe("primary");
    expect(renderer.resolve(sample("thought"), ctx)?.preview).toBe("omit");
    expect(renderer.resolve(sample("step"), ctx)?.preview).toBe("detail");
  });
});

describe("SessionManager read-only inspection, search, and state management", () => {
  it("counts history pages and scans search hits within the selected group only", () => {
    const { plugin, createSession } = setup();
    const { id, executor } = createSession("Grouped notes");
    let last!: string, plain!: string;
    executor.commit(writer => {
      writer.append(PrimaryNote, { text: "Review first" }, { group: "a" });
      last = writer.append(PrimaryNote, { text: "Review second" }, { group: "a" });
      plain = writer.append(PrimaryNote, { text: "Review general" });
      writer.append(PrimaryNote, { text: "Review other" }, { group: "b" });
    });
    expect(plugin.sessions.history(id, { scope: "timeline", group: "a", limit: 1 })).toMatchObject({
      totalMatched: 2, truncated: true, items: [{ id: last, group: "a" }],
    });
    expect(plugin.sessions.search({ query: "Review", sessionIds: [id], group: null })).toMatchObject({
      recordsScanned: 1, matches: [{ recordId: plain }],
    });
    expect(plugin.sessions.search({ query: "Review", sessionIds: [id], group: "a", limit: 1 })).toMatchObject({
      truncated: true, matches: [{ recordId: last, group: "a" }],
    });
  });

  it("inspects current and other sessions, respects branches and preview levels, and never wakes sleeping or archived sessions", async () => {
    const { app, createSession, setupCallerWithManager, call, getAttachedCount } = setup();
    const current = createSession("Control Room");
    const { manager, capabilities } = await setupCallerWithManager(current.executor);

    const other = createSession("Design Review");
    await other.executor.create(CreateGuarded, {});
    let firstId = "";
    let abandonedId = "";
    let answerId = "";
    other.executor.commit(writer => {
      firstId = writer.append(PrimaryNote, { text: "Alpha baseline discussion about deployment." });
      abandonedId = writer.append(PrimaryNote, { text: "Discarded draft mentioning secret-branch-keyword." });
    });
    // Rewind to firstId and create a new active timeline with answer, thought, and step.
    app.sessions.tree.select(other.id, firstId);
    other.executor.commit(writer => {
      writer.append(DynamicEntry, { kind: "thought", body: "Private thinking about secret-thought-keyword." });
      writer.append(DynamicEntry, { kind: "step", body: "Detailed step about tool-error-keyword." });
      answerId = writer.append(DynamicEntry, { kind: "answer", body: `Final conclusion: ${"Z".repeat(2500)} deployment-ready.` });
    });

    const beforeSleepOpenedAt = app.sessions.tree.catalogEntry(other.id).lastOpenedAt;
    const attachCountBeforeSleep = getAttachedCount();
    app.sessions.tree.sleep(other.id);

    // 1. Inspecting Session Manager resource exposes current session status.
    const resourceInspection = await capabilities.inspect(manager.id);
    expect(resourceInspection).toMatchObject({
      kind: "succeeded",
      data: {
        state: {
          currentSession: { id: current.id, title: "Control Room", lifecycle: "active" },
          workspace: { active: 1, sleeping: 1, archived: 0 },
        },
      },
    });

    // 2. Searching with default levels=['primary'] finds active timeline answers/notes,
    // skips thinking ('omit'), skips steps ('detail'), and skips rewound branches.
    const primarySearch = await call(capabilities, manager, "session_search", null, { query: "keyword" });
    expect(primarySearch.kind).toBe("succeeded");
    expect(SessionSearchResult.schema.parse(primarySearch.data).matches).toEqual([]);

    const stepSearch = await call(capabilities, manager, "session_search", null, {
      query: "tool-error-keyword", levels: ["detail"],
    });
    expect(stepSearch.kind).toBe("succeeded");
    expect(SessionSearchResult.schema.parse(stepSearch.data).matches).toMatchObject([
      { level: "detail" },
    ]);

    const thoughtSearch = await call(capabilities, manager, "session_search", null, {
      query: "secret-thought-keyword", levels: ["omit"],
    });
    expect(thoughtSearch.kind).toBe("succeeded");
    expect(SessionSearchResult.schema.parse(thoughtSearch.data).matches).toMatchObject([{ level: "omit" }]);

    const allBranchesSearch = await call(capabilities, manager, "session_search", null, {
      query: "secret-branch-keyword", scope: "session", levels: ["primary"],
    });
    expect(allBranchesSearch.kind).toBe("succeeded");
    expect(SessionSearchResult.schema.parse(allBranchesSearch.data).matches).toMatchObject([
      { recordId: abandonedId },
    ]);

    // 3. Read truncated record data and continue via fieldPath slice.
    const read = await call(capabilities, manager, "session_read_records", { sessionId: other.id }, {
      recordIds: [answerId], maxStringLength: 100,
    });
    expect(read.kind).toBe("succeeded");
    const parsedRead = SessionReadRecordsResult.schema.parse(read.data);
    expect(parsedRead.mode).toBe("records");
    if (parsedRead.mode !== "records") throw new Error("Expected records mode");
    const recordData = parsedRead.records[0]!;
    expect(recordData.truncatedPaths).toMatchObject([{ path: "body", shown: 100 }]);

    const tail = await call(capabilities, manager, "session_read_records", { sessionId: other.id }, {
      recordId: answerId, fieldPath: "body", offset: recordData.truncatedPaths[0]!.length - 20, limit: 50,
    });
    expect(tail.kind).toBe("succeeded");
    const parsedTail = SessionReadRecordsResult.schema.parse(tail.data);
    expect(parsedTail.mode).toBe("field");
    if (parsedTail.mode !== "field") throw new Error("Expected field mode");
    expect(parsedTail.slice.hasMore).toBe(false);
    expect(parsedTail.slice.text).toContain("deployment-ready.");

    // 4. Verify reading and searching did NOT wake the sleeping session, touch lastOpenedAt, or reattach resources.
    const afterEntry = app.sessions.tree.catalogEntry(other.id);
    expect(afterEntry.lifecycle).toBe("sleeping");
    expect(afterEntry.lastOpenedAt).toBe(beforeSleepOpenedAt);
    expect(getAttachedCount()).toBe(attachCountBeforeSleep);
  });

  it("protects current session from all state writes, updates other session state without writing history, and honors archive warnings/force", async () => {
    const { app, createSession, setupCallerWithManager, call, warnedSessions } = setup();
    const current = createSession("Control Room");
    const { manager, capabilities } = await setupCallerWithManager(current.executor);

    const target = createSession("Worker Session");
    await target.executor.create(CreateGuarded, {});
    const folderId = randomUUID();
    app.execute({ type: "folder.create", id: folderId, name: "Work", color: "blue" });

    // Current session is write-protected for every mutation tool, even with force=true.
    const selfState = await call(capabilities, manager, "session_set_state", { sessionId: current.id }, { keepAwake: true });
    expect(selfState).toMatchObject({ kind: "rejected", error: { code: "current_session_protected" } });
    const selfArchive = await call(capabilities, manager, "session_archive", { sessionId: current.id }, { force: true });
    expect(selfArchive).toMatchObject({ kind: "rejected", error: { code: "current_session_protected" } });
    const selfRestore = await call(capabilities, manager, "session_restore", { sessionId: current.id }, {});
    expect(selfRestore).toMatchObject({ kind: "rejected", error: { code: "current_session_protected" } });

    // Updating state on another session changes catalog metadata without appending any history node.
    const countBefore = app.sessions.tree.inspectStored(target.id).all.length;
    const updated = await call(capabilities, manager, "session_set_state", { sessionId: target.id }, {
      completed: true, keepAwake: true, folderId,
    });
    expect(updated).toMatchObject({
      kind: "succeeded",
      data: { session: { id: target.id, completed: true, keepAwake: true, folderId } },
    });
    expect(app.sessions.tree.inspectStored(target.id).all.length).toBe(countBefore);

    // Archiving an active session with disposal warnings returns archived=false unless force=true.
    warnedSessions.add(target.id);
    const blocked = await call(capabilities, manager, "session_archive", { sessionId: target.id }, {});
    expect(blocked).toMatchObject({
      kind: "succeeded",
      data: { archived: false, warnings: [{ title: "Guarded" }] },
    });
    expect(app.sessions.tree.catalogEntry(target.id).lifecycle).toBe("active");

    const forced = await call(capabilities, manager, "session_archive", { sessionId: target.id }, { force: true });
    expect(forced).toMatchObject({
      kind: "succeeded",
      data: { archived: true, session: { id: target.id, lifecycle: "archived" } },
    });

    // Archived sessions remain readable via session_inspect without waking, but reject state edits until restored.
    const inspectedArchived = await call(capabilities, manager, "session_inspect", { sessionId: target.id }, {});
    expect(inspectedArchived).toMatchObject({
      kind: "succeeded",
      data: { session: { id: target.id, lifecycle: "archived" } },
    });
    const editArchived = await call(capabilities, manager, "session_set_state", { sessionId: target.id }, { completed: false });
    expect(editArchived).toMatchObject({ kind: "rejected", error: { code: "conflict" } });

    // Restoring returns the session to active state.
    const restored = await call(capabilities, manager, "session_restore", { sessionId: target.id }, {});
    expect(restored).toMatchObject({
      kind: "succeeded",
      data: { session: { id: target.id, lifecycle: "active" } },
    });
    expect(app.sessions.tree.catalogEntry(target.id).lifecycle).toBe("active");
  });

  it("enforces empty-array filters, invalid limits, raw host readRecords, RecordRef search matches, and chunked early stop", async () => {
    const { app, plugin, createSession } = setup();
    const s = createSession("Bulk Session");
    const ids: string[] = [];
    s.executor.commit(writer => {
      for (let i = 0; i < 80; i++) {
        ids.push(writer.append(PrimaryNote, { text: `Record ${i} needle-token-${i}` }));
      }
    });

    const mgmt = plugin.sessions;
    // Host readRecords returns unmutated JSON payloads.
    const raw = mgmt.readRecords(s.id, [ids[0]!]);
    expect(raw[0]!.data).toEqual({ text: "Record 0 needle-token-0" });

    // Empty-array filters match nothing rather than falling back to unfiltered.
    expect(mgmt.list({ lifecycles: [] })).toEqual([]);
    expect(mgmt.history(s.id, { scope: "timeline", levels: [] }).items).toEqual([]);
    expect(mgmt.history(s.id, { scope: "timeline", contracts: [] }).items).toEqual([]);
    expect(mgmt.search({ query: "needle-token", sessionIds: [] }).matches).toEqual([]);
    expect(mgmt.search({ query: "needle-token", levels: [] }).matches).toEqual([]);

    // Invalid / NaN limits reject with invalid_argument.
    expect(() => mgmt.list({ limit: Number.NaN })).toThrowError("Limit must be a positive number.");
    expect(() => mgmt.history(s.id, { scope: "timeline", limit: 0 })).toThrowError("Limit must be a positive number.");
    expect(() => mgmt.search({ query: "needle-token", limit: Number.NaN })).toThrowError("Limit must be a positive number.");

    // Search returns RecordRef contracts and stops early without scanning all 80 records.
    const found = mgmt.search({ query: "needle-token", limit: 2 });
    expect(found.matches).toHaveLength(2);
    expect(found.matches[0]!.contract).toEqual({ id: PrimaryNote.id });
    expect(found.truncated).toBe(true);
    expect(found.recordsScanned).toBeLessThan(80);

    // Unknown session ID in search maps SessionError to PluginApiError("not_found").
    expect(() => mgmt.search({ query: "needle-token", sessionIds: ["missing-session"] })).toThrowError(/not found/i);
    expect(app.sessions.tree.lifecycle(s.id)).toBe("active");
  });
});
