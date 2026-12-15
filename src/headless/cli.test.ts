import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { createInterface } from "node:readline";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { defineEntry, pluginNamespace } from "@asterism-app/sdk/contracts";
import { definePlugin, implementEntry, type ResourceRef } from "@asterism-app/sdk/runtime";
import { Agent, AgentTurnEnded, ConversationEntry, CreateAgent, SubmitAgentInput } from "@asterism-app/builtin-api/contracts";
import { AnswerQuestion, QuestionsChanged } from "../../packages/builtin/src/questions/contract.ts";
import { BuiltinApplicationService } from "../../packages/builtin/src/testing.ts";
import { parseHeadlessArgs, runHeadlessCommand } from "./cli.ts";

const directories: string[] = [];
const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
  for (const dir of directories.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  directories.push(dir);
  return dir;
}

async function seedDemoModel(service: BuiltinApplicationService): Promise<void> {
  await service.configuration.execute({
    type: "languageModelProvider.save",
    id: null,
    value: {
      id: "demo", name: "Demo", protocol: "openai-responses", baseUrl: "https://example.invalid/v1",
      enabled: true, auth: "api_key", apiKey: "secret", compatibility: [],
    },
  });
  await service.configuration.execute({
    type: "languageModel.save",
    id: null,
    value: {
      providerId: "demo", modelId: "m1", name: "M1", enabled: true, contextWindow: 32_000, cost: null,
      compatibility: [], capabilities: { reasoning: false, tools: true, thinkingLevels: [] },
      generation: { temperature: null, topP: null, maxOutputTokens: null },
    },
  });
}

describe("parseHeadlessArgs", () => {
  it("parses entries and run commands with repeatable plugin flags, inline values, and stdin dash", () => {
    expect(parseHeadlessArgs(["entries", "--data-dir=/tmp/d", "--plugin", "/p1", "--plugin=/p2"])).toEqual({
      kind: "entries", dataDir: "/tmp/d", plugins: ["/p1", "/p2"],
    });
    expect(parseHeadlessArgs(["run", "--input-file", "-", "--", "example.plugin"])).toEqual({
      kind: "run", target: "example.plugin", dataDir: null, plugins: [], input: undefined, inputFile: "-",
    });
  });

  it("rejects unknown commands, unknown flags, missing target, and conflicting input flags", () => {
    expect(() => parseHeadlessArgs(["unknown"])).toThrow(/Unknown command/);
    expect(() => parseHeadlessArgs(["entries", "--input", "{}"])).toThrow(/Unknown option/);
    expect(() => parseHeadlessArgs(["run"])).toThrow(/Missing entry or plugin ID/);
    expect(() => parseHeadlessArgs(["run", "a/b", "--input", "{}", "--input-file", "in.json"])).toThrow(/either --input or --input-file/);
  });
});

describe("Headless Entry execution, stdio claiming, live progress watching, and per-session interaction claims", () => {
  it("uses default dataDir, supports unified ConversationEntry, and lets protocol entries claim stdio exclusively", async () => {
    const ns = pluginNamespace("test.stdio-entry");
    const ProtocolEntry = defineEntry(ns.name("server"), {
      title: "Protocol server",
      description: "Claim stdio and echo JSON-RPC lines.",
      input: z.strictObject({ doubleClaim: z.boolean().optional() }),
      output: z.strictObject({ handled: z.number().int() }),
    });
    const protocolPlugin = definePlugin({
      namespace: ns,
      setup() {
        return {
          entries: [implementEntry(ProtocolEntry, async ({ doubleClaim }, ctx) => {
            expect(ctx.wait).toBe(true);
            const streams = ctx.stdio!.claim();
            if (doubleClaim) ctx.stdio!.claim();
            let handled = 0;
            const rl = createInterface({ input: streams.stdin });
            for await (const line of rl) {
              if (!line.trim()) continue;
              const req = JSON.parse(line) as { id: number; method: string };
              handled++;
              streams.stdout.write(`${JSON.stringify({ id: req.id, result: `ok:${req.method}` })}\n`);
            }
            return { handled };
          })],
        };
      },
    });

    let declaredTools: string[] = [];
    const dataDir = tempDir("asterism-headless-test-");
    const service = new BuiltinApplicationService(dataDir, {
      interactive: false,
      plugins: [protocolPlugin],
      adapterFactory: () => ({
        format: () => "test",
        validate() {},
        prepare(input) {
          declaredTools = input.tools.map(tool => tool.name);
          return {
            async *stream() {
              yield { type: "part.start", part: { id: "t1", kind: "text" } } as const;
              yield { type: "part.delta", partId: "t1", delta: "Done without shackles." } as const;
              yield { type: "part.end", partId: "t1" } as const;
              yield { type: "finish", reason: "stop", usage: null } as const;
            },
          };
        },
      }),
    });
    cleanups.push(() => service.close());
    await seedDemoModel(service);

    const openedDirs: string[] = [];
    const openMock = async (options: { dataDir: string; plugins: readonly string[] }) => {
      openedDirs.push(options.dataDir);
      return { service, close: async () => {} };
    };

    // 1. Long-lived stdio protocol entry claims stdin/stdout without CLI pre-reading stdin or wrapping stdout.
    let readStdinCalled = false;
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    const stdoutChunks: string[] = [];
    stdout.on("data", chunk => stdoutChunks.push(chunk.toString("utf8")));
    stdin.write('{"id":1,"method":"initialize"}\n{"id":2,"method":"session/new"}\n');
    stdin.end();

    const cliOut: string[] = [];
    const code1 = await runHeadlessCommand(
      parseHeadlessArgs(["run", "test.stdio-entry"]),
      openMock,
      {
        readStdin: async () => { readStdinCalled = true; return ""; },
        writeOut: text => { cliOut.push(text); },
        writeErr: () => {},
        stdio: { stdin, stdout, stderr },
      },
      new AbortController().signal,
      dataDir,
    );
    expect(code1).toBe(0);
    expect(openedDirs[0]).toBe(dataDir);
    expect(readStdinCalled).toBe(false);
    expect(cliOut).toEqual([]);
    expect(stdoutChunks.join("").trim().split("\n").map(line => JSON.parse(line))).toEqual([
      { id: 1, result: "ok:initialize" },
      { id: 2, result: "ok:session/new" },
    ]);

    // 2. Rejects claiming stdio twice or after --input-file - already consumed stdin.
    await expect(runHeadlessCommand(
      parseHeadlessArgs(["run", ProtocolEntry.id, "--input-file", "-"]),
      openMock,
      {
        readStdin: async () => "{}",
        writeOut: () => {},
        writeErr: () => {},
        stdio: { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() },
      },
      new AbortController().signal,
      dataDir,
    )).rejects.toThrow(/already consumed/);

    await expect(runHeadlessCommand(
      parseHeadlessArgs(["run", ProtocolEntry.id, "--input", '{"doubleClaim":true}']),
      openMock,
      {
        readStdin: async () => "",
        writeOut: () => {},
        writeErr: () => {},
        stdio: { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() },
      },
      new AbortController().signal,
      dataDir,
    )).rejects.toThrow(/already been claimed/);

    // 3. Builtin ConversationEntry stays unified across GUI and headless with ask_user omitted by default.
    const out2: string[] = [];
    const code2 = await runHeadlessCommand(
      parseHeadlessArgs([
        "run", ConversationEntry.id, "--data-dir", dataDir,
        "--input", JSON.stringify({ prompt: "Say hello", selection: { agent: "general", model: "demo/m1", thinking: null } }),
      ]),
      openMock,
      { readStdin: async () => "", writeOut: text => { out2.push(text); }, writeErr: () => {} },
      new AbortController().signal,
      "/unused/default",
    );
    expect(code2).toBe(0);
    expect(JSON.parse(out2.join(""))).toMatchObject({
      entry: ConversationEntry.id,
      output: { status: "completed", text: "Done without shackles." },
    });
    expect(declaredTools).not.toContain("ask_user");
    expect(declaredTools).toContain("resource_create");
    expect(declaredTools).toContain("creation_list");
    expect(declaredTools).toContain("skill_read");
    expect(declaredTools).toContain("update_steps");
  });

  it("streams live token progress via sessions.watch and scopes ask_user availability via sessions.claimInteraction", async () => {
    const ns = pluginNamespace("test.surface-entry");
    const InteractiveSurfaceEntry = defineEntry(ns.name("surface"), {
      title: "Interactive surface",
      description: "Demonstrate live streaming progress and per-session interaction claiming in headless mode.",
      input: z.strictObject({}),
      output: z.strictObject({
        streamedFirstChunk: z.boolean(),
        askedUser: z.boolean(),
        finalAnswerSeenByModel: z.boolean(),
      }),
    });

    let releaseFirstChunk!: () => void;
    const firstChunkObserved = new Promise<void>(resolve => { releaseFirstChunk = resolve; });
    const declaredByCall: string[][] = [];
    let callIndex = 0;
    let finalAnswerSeenByModel = false;

    const surfacePlugin = definePlugin({
      namespace: ns,
      setup(plugin) {
        let subSeq = 0;
        const waitTurn = async (sessionId: string, agentRef: ResourceRef, prompt: string, signal: AbortSignal) => {
          let done!: () => void;
          const settled = new Promise<void>(resolve => { done = resolve; });
          const sub = plugin.ipc.events.subscribe(
            AgentTurnEnded,
            { source: { sessionId, resourceId: agentRef.id }, signal },
            ({ data }) => { if (data.settled) done(); },
          );
          try {
            await sub.ready;
            await plugin.session(sessionId).invoke(SubmitAgentInput, agentRef, {
              submissionId: `sub000000000000${++subSeq}`.slice(-16),
              parts: [{ kind: "text", text: prompt }],
              mode: "follow",
              sender: { kind: "user" },
            });
            await settled;
          } finally {
            sub.close();
          }
        };

        return {
          entries: [implementEntry(InteractiveSurfaceEntry, async (_input, ctx) => {
            let claimedAgent!: ResourceRef;
            let unclaimedAgent!: ResourceRef;

            const claimedSession = await plugin.sessions.create("surface-claimed", async prep => {
              const prepared = await prep.prepare(CreateAgent, { selection: { agent: "general", model: "demo/m1", thinking: null } });
              return { title: "Claimed", initialize(ws) { claimedAgent = ws.create(prepared); } };
            }, { signal: ctx.signal });

            const unclaimedSession = await plugin.sessions.create("surface-unclaimed", async prep => {
              const prepared = await prep.prepare(CreateAgent, { selection: { agent: "general", model: "demo/m1", thinking: null } });
              return { title: "Unclaimed", initialize(ws) { unclaimedAgent = ws.create(prepared); } };
            }, { signal: ctx.signal });

            // Claim interaction ONLY on claimedSession and subscribe to live streaming + QuestionsChanged.
            const interaction = plugin.sessions.claimInteraction(claimedSession, { signal: ctx.signal });
            let streamedFirstChunk = false;
            const watch = plugin.sessions.watch(claimedSession, progress => {
              const textBlock = progress.live.find(block => block.objectId === claimedAgent.id && block.kind === "text");
              if (textBlock && textBlock.kind === "text" && textBlock.text.includes("Hello ")) {
                streamedFirstChunk = true;
                releaseFirstChunk();
              }
            }, { signal: ctx.signal });

            let askedUser = false;
            const questionSub = plugin.ipc.events.subscribe(QuestionsChanged, { signal: ctx.signal }, ({ data }) => {
              if (data.sessionId !== claimedSession || !data.pending.length) return;
              askedUser = true;
              const pending = data.pending[0]!;
              void plugin.ipc.calls.invoke(AnswerQuestion, {
                id: pending.id,
                submission: {
                  answers: [{ id: "q1", status: "answered", selected: ["opt-b"] }],
                  message: "Proceed with option B.",
                },
              }, { object: claimedAgent });
            });

            try {
              await questionSub.ready;
              // Turn 1 on claimedSession: ask_user is available, called, answered, and live streaming fires.
              await waitTurn(claimedSession, claimedAgent, "Ask me first", ctx.signal);
              // Turn 2 on sibling unclaimedSession while claim is STILL open: ask_user must stay hidden.
              await waitTurn(unclaimedSession, unclaimedAgent, "Unclaimed sibling", ctx.signal);
            } finally {
              questionSub.close();
              watch.close();
              interaction.close();
            }

            // Turn 3 on claimedSession AFTER claim.close(): ask_user must be hidden again.
            await waitTurn(claimedSession, claimedAgent, "After release", ctx.signal);

            return { streamedFirstChunk, askedUser, finalAnswerSeenByModel };
          })],
        };
      },
    });

    const dataDir = tempDir("asterism-headless-surface-");
    const service = new BuiltinApplicationService(dataDir, {
      interactive: false,
      plugins: [surfacePlugin],
      adapterFactory: () => ({
        format: () => "test",
        validate() {},
        prepare(input) {
          const idx = callIndex++;
          declaredByCall.push(input.tools.map(tool => tool.name));
          if (idx === 1) {
            const serialized = JSON.stringify(input.messages);
            finalAnswerSeenByModel = serialized.includes("opt-b") && serialized.includes("Proceed with option B.");
          }
          return {
            async *stream(signal) {
              if (idx === 0) {
                yield {
                  type: "part.start",
                  part: { id: "p-tc-1", kind: "toolcall", callId: "tc-1", name: "ask_user", inputKind: "structured" },
                } as const;
                yield {
                  type: "part.end",
                  partId: "p-tc-1",
                  input: {
                    kind: "structured",
                    value: {
                      questions: [{
                        id: "q1",
                        type: "single",
                        question: "Pick a target",
                        options: [
                          { id: "opt-a", label: "Alpha" },
                          { id: "opt-b", label: "Beta" },
                        ],
                      }],
                    },
                  },
                } as const;
                yield { type: "finish", reason: "tool-calls", usage: null } as const;
                return;
              }
              if (idx === 1) {
                yield { type: "part.start", part: { id: "t1", kind: "text" } } as const;
                yield { type: "part.delta", partId: "t1", delta: "Hello " } as const;
                await Promise.race([
                  firstChunkObserved,
                  new Promise<void>(resolve => {
                    if (signal.aborted) resolve();
                    else signal.addEventListener("abort", () => resolve(), { once: true });
                  }),
                ]);
                yield { type: "part.delta", partId: "t1", delta: "world!" } as const;
                yield { type: "part.end", partId: "t1" } as const;
                yield { type: "finish", reason: "stop", usage: null } as const;
                return;
              }
              yield { type: "part.start", part: { id: `t-${idx}`, kind: "text" } } as const;
              yield { type: "part.delta", partId: `t-${idx}`, delta: "ok" } as const;
              yield { type: "part.end", partId: `t-${idx}` } as const;
              yield { type: "finish", reason: "stop", usage: null } as const;
            },
          };
        },
      }),
    });
    cleanups.push(() => service.close());
    await seedDemoModel(service);

    const out: string[] = [];
    const code = await runHeadlessCommand(
      parseHeadlessArgs(["run", InteractiveSurfaceEntry.id, "--data-dir", dataDir]),
      async () => ({ service, close: async () => {} }),
      { readStdin: async () => "", writeOut: text => { out.push(text); }, writeErr: () => {} },
      new AbortController().signal,
      dataDir,
    );
    expect(code).toBe(0);
    expect(JSON.parse(out.join(""))).toEqual({
      entry: InteractiveSurfaceEntry.id,
      output: { streamedFirstChunk: true, askedUser: true, finalAnswerSeenByModel: true },
    });
    // Call 0 & 1 (claimed session): ask_user visible.
    expect(declaredByCall[0]).toContain("ask_user");
    expect(declaredByCall[1]).toContain("ask_user");
    // Call 2 (sibling unclaimed session while claim is active): ask_user hidden.
    expect(declaredByCall[2]).not.toContain("ask_user");
    // Call 3 (claimed session after claim.close()): ask_user hidden again.
    expect(declaredByCall[3]).not.toContain("ask_user");
  });
});
