import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { nanoid } from "nanoid";
import { expect, it } from "vitest";
import { defineModule, type PluginContext } from "@asterism-app/sdk/runtime";
import { AgentInputMessage, CreateAgent, CreateReactor, SubmitReactorInput, ToolExecution } from "@asterism-app/builtin-api/contracts";
import { RunEnded } from "../../../../packages/builtin/src/reactor/contract.ts";
import { BuiltinApplicationService } from "../../../../packages/builtin/src/testing.ts";

it("runs a second queued Reactor input without carrying over the first run's conversation", async ({ onTestFinished }) => {
  const root = mkdtempSync(join(tmpdir(), "asterism-reactor-"));
  const requests: string[] = [];
  let plugin!: PluginContext;
  let release!: () => void, finish!: () => void;
  const submitted = new Promise<void>(resolve => { release = resolve; });
  const ended = new Promise<void>(resolve => { finish = resolve; });
  let endCount = 0;
  let app: BuiltinApplicationService | undefined;
  onTestFinished(async () => {
    release();
    try { await app?.close(); }
    finally { rmSync(root, { recursive: true, force: true }); }
  });
  app = new BuiltinApplicationService(root, {
    skillDirectories: [],
    adapterFactory: () => ({
      format: () => "test", validate() {},
      prepare(input) {
        requests.push(input.messages.flatMap(message =>
          message.parts.flatMap(part => part.kind === "text" ? [part.text] : [])).join("\n"));
        const first = requests.length === 1;
        return { async *stream() {
          // Keep the only slot occupied until the second submission has been accepted.
          await submitted;
          if (first) {
            yield { type: "part.start", part: { id: "step", kind: "toolcall", name: "update_steps", inputKind: "structured", callId: "step" } } as const;
            yield { type: "part.end", partId: "step", input: { kind: "structured", value: {
              steps: [{ title: "Verify subtotal", status: "done" }],
            } } } as const;
            yield { type: "finish", reason: "tool-calls", usage: null } as const;
            return;
          }
          yield { type: "part.start", part: { id: "body", kind: "text" } } as const;
          yield { type: "part.delta", partId: "body", delta: "Local receipt" } as const;
          yield { type: "part.end", partId: "body" } as const;
          yield { type: "finish", reason: "stop", usage: null } as const;
        } };
      },
    }),
  }, defineModule(context => {
    plugin = context;
    return { observers: [{ id: "run-endings", committed({ records }) {
      endCount += RunEnded.decodeAll(records).length;
      if (endCount === 2) finish();
    } }] };
  }));
  await app.configuration.execute({ type: "languageModelProvider.save", id: null, value: {
    id: "test", name: "Test", protocol: "openai-responses", baseUrl: "https://example.invalid", auth: "none",
    enabled: true, transport: "http", compaction: "summary", compatibility: [], apiKey: "",
  } });
  await app.configuration.execute({ type: "languageModel.save", id: null, value: {
    providerId: "test", name: "Test", modelId: "test", enabled: true, contextWindow: null, cost: null, compatibility: [],
    capabilities: { tools: true, reasoning: false, thinkingLevels: [] }, generation: { temperature: null, topP: null, maxOutputTokens: null },
  } });
  const session = plugin.session(app.sessions.tree.create("Reactor"));
  const selection = { agent: "general", model: "test/test", thinking: null };
  const { title, ...resource } = await session.create(CreateAgent, { selection, title: "Sender" });
  const reactor = await session.create(CreateReactor, { selection, concurrency: 1 });
  for (const text of ["Review invoice", "Inspect shipment"]) {
    await session.invoke(SubmitReactorInput, reactor, {
      submissionId: nanoid(16), sender: { kind: "agent", resource, name: title }, parts: [{ kind: "text", text }],
    });
  }
  release();
  await ended;

  const { records } = session.snapshot();
  const scope = { scope: "timeline", source: reactor.id } as const;
  const groups = records.query(AgentInputMessage, scope).map(input => input.record.group);
  expect(groups).toEqual([expect.any(String), expect.any(String)]);
  expect(groups[0]).not.toBe(groups[1]);
  expect(records.query(RunEnded, scope)).toMatchObject(groups.map(group => ({ record: { group }, data: { reason: "completed" } })));
  expect(records.query(ToolExecution, scope)).toMatchObject([
    { record: { group: groups[0] }, data: { output: { kind: "succeeded" } } },
  ]);
  expect(requests).toEqual([
    expect.stringContaining("Review invoice"), expect.stringContaining("Review invoice"), expect.stringContaining("Inspect shipment"),
  ]);
  expect(requests[1]).not.toContain("Inspect shipment");
  expect(requests[2]).not.toContain("Review invoice");
  expect(requests[2]).not.toContain("Local receipt");
});
