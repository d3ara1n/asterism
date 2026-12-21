import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { defineEntry, defineHeadlessCommand, pluginNamespace } from "@asterism-app/sdk/contracts";
import {
  definePlugin, implementEntry, implementHeadlessCommand, PluginApiError, type ResourceRef,
} from "@asterism-app/sdk/runtime";
import {
  AgentTurnEnded, AnswerQuestion, ConversationEntry, CreateAgent, QuestionsChanged, RunConversationCommand, SubmitAgentInput,
} from "@asterism-app/builtin-api/contracts";
import { startLocalIpcServer } from "@asterism-app/runtime/ipc/server.ts";
import { connectLocalIpc } from "@asterism-app/runtime/ipc/client.ts";
import type { ModelAdapter } from "@asterism-app/runtime/model/contract.ts";
import { BuiltinApplicationService } from "../../builtin/src/testing.ts";
import { parseHeadlessArgs, runHeadlessCommand } from "./cli.ts";

async function seedDemoModel(service: BuiltinApplicationService): Promise<void> {
  if (service.configuration.languageModelCatalog().languageModelProviders.some(p => p.id === "demo")) return;
  await service.configuration.execute({
    type: "languageModelProvider.save",
    id: null,
    value: {
      id: "demo", name: "Demo", protocol: "openai-responses", baseUrl: "https://example.invalid/v1",
      enabled: true, auth: "api_key", apiKey: "secret", transport: "http", compaction: "summary", compatibility: [],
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

describe("headless CLI", () => {
  const dirs: string[] = [];
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length) await cleanups.pop()!();
    while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
  });

  it("parses entries, commands, and run with --data-dir, --plugin, --no-user-skills, and --no-attach", () => {
    expect(parseHeadlessArgs([])).toEqual({ kind: "help" });
    expect(parseHeadlessArgs(["entries"])).toEqual({
      kind: "entries",
      dataDir: null,
      plugins: [],
      noUserSkills: false,
      noAttach: false,
    });
    expect(parseHeadlessArgs(["commands", "--no-user-skills", "--no-attach", "--plugin", "/a"])).toEqual({
      kind: "commands",
      dataDir: null,
      plugins: ["/a"],
      noUserSkills: true,
      noAttach: true,
    });
    expect(parseHeadlessArgs(["run", "asterism.builtin/conversation.run", "--data-dir", "/tmp/d", "--input-file", "-"])).toEqual({
      kind: "run",
      target: "asterism.builtin/conversation.run",
      dataDir: "/tmp/d",
      plugins: [],
      noUserSkills: false,
      noAttach: false,
      input: undefined,
      inputFile: "-",
    });
    expect(() => parseHeadlessArgs(["start", "asterism.builtin/conversation"])).toThrow(/Unknown command/u);
    expect(() => parseHeadlessArgs(["run"])).toThrow(/Missing command or plugin ID/u);
    expect(() => parseHeadlessArgs(["run", "x", "--input", "{}", "--input-file", "-"])).toThrow(/not both/u);
  });

  it("separates pure session Entry from task and native stdio HeadlessCommands", async () => {
    const root = mkdtempSync(join(tmpdir(), "asterism-headless-cli-"));
    dirs.push(root);
    const dataDir = join(root, "data");
    const defaultDir = join(root, "default-data");
    const ns = pluginNamespace("test.protocol");

    const SessionSetupEntry = defineEntry(ns.name("setup"), {
      title: "Session setup",
      description: "Pure session assembly entry.",
      input: z.strictObject({ label: z.string() }),
      output: z.strictObject({ sessionId: z.string(), label: z.string() }),
    });
    const StdioServerCommand = defineHeadlessCommand(ns.name("server"), {
      kind: "stdio",
      title: "Test stdio protocol",
      description: "Echoes newline-delimited protocol messages over native stdio.",
    });
    const protocolPlugin = definePlugin({
      namespace: ns,
      setup(plugin) {
        return {
          entries: [implementEntry(SessionSetupEntry, async ({ label }, ctx) => {
            const sessionId = await plugin.sessions.create(`setup:${label}`, async () => ({
              title: label,
              initialize() { return undefined; },
            }), { signal: ctx.signal });
            return { sessionId, label };
          })],
          headlessCommands: [implementHeadlessCommand(StdioServerCommand, async (_input, ctx) => {
            const chunks: Buffer[] = [];
            for await (const chunk of ctx.stdin) {
              chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
            }
            const line = Buffer.concat(chunks).toString("utf8").trim();
            ctx.stdout.write(`{"echo":${JSON.stringify(line)}}\n`);
            return 0;
          })],
        };
      },
    });

    let declaredTools: string[] = [];
    const seenBootOptions: Array<{ dataDir: string; includeUserSkills: boolean }> = [];
    const open = async (options: { dataDir: string; plugins: readonly string[]; includeUserSkills: boolean }) => {
      seenBootOptions.push({ dataDir: options.dataDir, includeUserSkills: options.includeUserSkills });
      const service = new BuiltinApplicationService(options.dataDir, {
        plugins: [protocolPlugin],
        adapterFactory: (): ModelAdapter => ({
          format: () => "test",
          validate() {},
          prepare(input) {
            declaredTools = input.tools.map(tool => tool.name);
            return {
              async *stream() {
                yield { type: "part.start", part: { id: "t1", kind: "text" } } as const;
                yield { type: "part.delta", partId: "t1", delta: "Hello from headless" } as const;
                yield { type: "part.end", partId: "t1" } as const;
                yield { type: "finish", reason: "stop", usage: null } as const;
              },
            };
          },
        }),
      });
      await seedDemoModel(service);
      return { service, close: () => service.close() };
    };

    const run = async (argv: string[], stdinText = "") => {
      let stdout = "";
      let stderr = "";
      const stdin = new PassThrough();
      const outStream = new PassThrough();
      const errStream = new PassThrough();
      outStream.on("data", chunk => { stdout += chunk.toString("utf8"); });
      errStream.on("data", chunk => { stderr += chunk.toString("utf8"); });
      stdin.end(stdinText);
      const code = await runHeadlessCommand(
        parseHeadlessArgs(argv),
        open,
        {
          readStdin: async () => stdinText,
          writeOut: text => { stdout += text; },
          writeErr: text => { stderr += text; },
          stdio: { stdin, stdout: outStream, stderr: errStream },
        },
        new AbortController().signal,
        defaultDir,
      );
      return { code, stdout, stderr };
    };

    // 1. Default dataDir and --no-user-skills pass through cleanly; entries & commands are distinct lists.
    const listedEntries = await run(["entries", "--no-user-skills"]);
    expect(listedEntries.code).toBe(0);
    expect(seenBootOptions.at(-1)).toEqual({ dataDir: defaultDir, includeUserSkills: false });
    const entries = JSON.parse(listedEntries.stdout) as Array<{ id: string }>;
    expect(entries.map(item => item.id)).toEqual(expect.arrayContaining([ConversationEntry.id, SessionSetupEntry.id]));

    const listedCommands = await run(["commands", "--data-dir", dataDir]);
    expect(listedCommands.code).toBe(0);
    const commands = JSON.parse(listedCommands.stdout) as Array<{ id: string; kind: string }>;
    expect(commands).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: RunConversationCommand.id, kind: "task" }),
      expect.objectContaining({ id: StdioServerCommand.id, kind: "stdio" }),
    ]));

    // 2. Empty RunConversationCommand assembles an idle workspace cleanly without orphan background work.
    const opened = await run([
      "run", RunConversationCommand.id, "--data-dir", dataDir,
      "--input", JSON.stringify({ selection: { agent: "general", model: "demo/m1", thinking: null } }),
    ]);
    expect(opened.code).toBe(0);
    expect(JSON.parse(opened.stdout)).toMatchObject({
      command: RunConversationCommand.id,
      output: { status: "opened", text: null },
    });

    // 3. Builtin RunConversationCommand reuses ConversationEntry, runs to completion, and omits ask_user by default.
    const conv = await run([
      "run", RunConversationCommand.id, "--data-dir", dataDir,
      "--input", JSON.stringify({ prompt: "Say hello", selection: { agent: "general", model: "demo/m1", thinking: null } }),
    ]);
    expect(conv.code).toBe(0);
    expect(JSON.parse(conv.stdout)).toMatchObject({
      command: RunConversationCommand.id,
      output: { status: "completed", text: "Hello from headless" },
    });
    expect(declaredTools).not.toContain("ask_user");

    // 4. Native stdio protocol command owns raw stdin/stdout without any JSON envelope.
    const proto = await run(["run", "test.protocol", "--data-dir", dataDir], "ping-acp\n");
    expect(proto.code).toBe(0);
    expect(proto.stdout).toBe('{"echo":"ping-acp"}\n');

    // 5. Stdio protocol commands reject --input-file - upfront.
    await expect(run(["run", StdioServerCommand.id, "--data-dir", dataDir, "--input-file", "-"], "{}")).rejects.toThrow(/stdio protocol command/u);
  });

  it("uses public builtin-api question contracts with registerInteraction, auto-cancels on disconnect, and wakes sleeping sessions via sessions.open", async () => {
    const root = mkdtempSync(join(tmpdir(), "asterism-headless-interaction-"));
    dirs.push(root);
    const dataDir = join(root, "data");
    const ns = pluginNamespace("test.surface");

    const SurfaceCommand = defineHeadlessCommand(ns.name("surface"), {
      kind: "task",
      title: "Interactive surface command",
      description: "Exercises public question contracts, sessions.watch, sessions.open, and registerInteraction.",
      input: z.strictObject({}),
      output: z.strictObject({
        streamedTexts: z.array(z.string()),
        answeredQuestion: z.boolean(),
        cancelledOnDisconnect: z.boolean(),
        wokeSleepingSession: z.boolean(),
      }),
    });

    const declaredByPrompt: Record<string, string[]> = {};
    const seenToolOutcomes: string[] = [];
    const askedPrompts = new Set<string>();
    let resolveStreamed!: () => void;
    const streamedObserved = new Promise<void>(resolve => { resolveStreamed = resolve; });

    const surfacePlugin = definePlugin({
      namespace: ns,
      setup(plugin) {
        return {
          headlessCommands: [implementHeadlessCommand(SurfaceCommand, async (_input, ctx) => {
            const createSession = async (key: string) => {
              let agentRef!: ResourceRef;
              const sessionId = await plugin.sessions.create(key, async preparation => {
                const preparedAgent = await preparation.prepare(CreateAgent, {
                  selection: { agent: "general", model: "demo/m1", thinking: null },
                });
                return {
                  title: key,
                  initialize(session) { agentRef = session.create(preparedAgent); return undefined; },
                };
              }, { signal: ctx.signal });
              return { sessionId, agentRef };
            };

            const { sessionId: claimedSession, agentRef: claimedAgent } = await createSession("claimed-session");
            const { sessionId: siblingSession, agentRef: siblingAgent } = await createSession("sibling-session");

            const streamedTexts: string[] = [];
            let answeredQuestion = false;
            let cancelledOnDisconnect = false;

            const watch = plugin.sessions.watch(claimedSession, progress => {
              for (const block of progress.live) {
                if (block.kind === "text" && block.text) {
                  streamedTexts.push(block.text);
                  if (block.text.includes("Chunk:Ask first")) resolveStreamed();
                }
              }
            }, { signal: ctx.signal });

            const interaction = plugin.sessions.registerInteraction({ kind: "session", sessionId: claimedSession }, { signal: ctx.signal });
            expect(plugin.sessions.isInteractive(claimedSession)).toBe(true);
            expect(plugin.sessions.isInteractive(siblingSession)).toBe(false);

            let questionCount = 0;
            const qSub = plugin.ipc.events.subscribe(QuestionsChanged, { signal: ctx.signal }, ({ data }) => {
              if (data.sessionId !== claimedSession || !data.pending.length) return;
              const pending = data.pending[0]!;
              questionCount++;
              if (questionCount === 1) {
                answeredQuestion = true;
                void plugin.ipc.calls.invoke(
                  AnswerQuestion,
                  { id: pending.id, submission: { answers: [{ id: pending.questions[0]!.id, status: "answered", selected: [], text: "yes" }] } },
                  { object: claimedAgent },
                );
              } else if (questionCount === 2) {
                // Close interaction provider while ask_user is pending; host must cancel ask_user automatically.
                interaction.close();
                cancelledOnDisconnect = true;
              }
            });
            await qSub.ready;

            const sendAndWait = async (sessionId: string, agent: ResourceRef, submissionId: string, text: string) => {
              let resolveEnded!: () => void;
              const ended = new Promise<void>(resolve => { resolveEnded = resolve; });
              const sub = plugin.ipc.events.subscribe(
                AgentTurnEnded,
                { source: { sessionId, resourceId: agent.id } },
                ({ data }) => { if (data.settled) resolveEnded(); },
              );
              try {
                await sub.ready;
                await plugin.session(sessionId).invoke(SubmitAgentInput, agent, {
                  submissionId, mode: "follow", parts: [{ kind: "text", text }], sender: { kind: "user" }, interactive: true,
                }, { signal: ctx.signal });
                await ended;
              } finally {
                sub.close();
              }
            };

            let wokeSleepingSession = false;
            try {
              // Message 1 (claimedSession): ask_user visible, answered via public AnswerQuestion, live streaming observed.
              await sendAndWait(claimedSession, claimedAgent, "sub0000000000001", "Ask first");
              // Message 2 (siblingSession while claimedSession is interactive): ask_user must stay hidden.
              await sendAndWait(siblingSession, siblingAgent, "sub0000000000002", "No interaction");
              // Message 3 (claimedSession): ask_user invoked, interaction provider closes mid-wait -> cancelled automatically.
              await sendAndWait(claimedSession, claimedAgent, "sub0000000000003", "Ask then drop");
              // Message 4 (claimedSession after interaction closed): ask_user hidden again.
              expect(plugin.sessions.isInteractive(claimedSession)).toBe(false);
              await sendAndWait(claimedSession, claimedAgent, "sub0000000000004", "After drop");

              // Verify sessions.open is idempotent on active sessions and rejects archived sessions.
              expect(plugin.sessions.open(claimedSession).lifecycle).toBe("active");
              await plugin.sessions.archive(siblingSession);
              expect(() => plugin.sessions.open(siblingSession)).toThrow(/archived/iu);
              expect(plugin.sessions.restore(siblingSession).lifecycle).toBe("active");
              wokeSleepingSession = true;
            } finally {
              qSub.close();
              interaction.close();
              watch.close();
            }

            return { streamedTexts, answeredQuestion, cancelledOnDisconnect, wokeSleepingSession };
          })],
        };
      },
    });

    const open = async (options: { dataDir: string }) => {
      const service = new BuiltinApplicationService(options.dataDir, {
        plugins: [surfacePlugin],
        adapterFactory: (): ModelAdapter => ({
          format: () => "test",
          validate() {},
          prepare(input) {
            const promptTexts = input.messages
              .filter(item => item.kind === "input")
              .flatMap(item => item.parts.flatMap(part => part.kind === "text" ? [part.text] : []));
            const lastPrompt = promptTexts.at(-1) ?? "";
            const promptTag = lastPrompt.includes("Ask first") ? "Ask first"
              : lastPrompt.includes("No interaction") ? "No interaction"
              : lastPrompt.includes("Ask then drop") ? "Ask then drop"
              : lastPrompt.includes("After drop") ? "After drop"
              : "";
            const isAgentTurn = input.tools.length > 0;
            if (isAgentTurn && promptTag) {
              declaredByPrompt[promptTag] = input.tools.map(tool => tool.name);
            }
            for (const item of input.messages) {
              if (item.kind === "result") {
                const text = item.parts.flatMap(part => part.kind === "text" ? [part.text] : []).join(" ");
                seenToolOutcomes.push(text);
              }
            }
            const shouldAsk = isAgentTurn
              && (promptTag === "Ask first" || promptTag === "Ask then drop")
              && !askedPrompts.has(promptTag);
            if (shouldAsk) askedPrompts.add(promptTag);
            return {
              async *stream(signal) {
                if (shouldAsk) {
                  const id = promptTag === "Ask first" ? "tc-1" : "tc-2";
                  yield {
                    type: "part.start",
                    part: { id, kind: "toolcall", callId: `call-${id}`, name: "ask_user", inputKind: "structured" },
                  } as const;
                  yield {
                    type: "part.end",
                    partId: id,
                    input: {
                      kind: "structured",
                      value: {
                        questions: [{ id: "q1", type: "text", question: "Proceed?" }],
                      },
                    },
                  } as const;
                  yield { type: "finish", reason: "tool-calls", usage: null } as const;
                  return;
                }
                yield { type: "part.start", part: { id: "txt", kind: "text" } } as const;
                yield { type: "part.delta", partId: "txt", delta: `Chunk:${promptTag} ` } as const;
                if (promptTag === "Ask first") {
                  await Promise.race([
                    streamedObserved,
                    new Promise<void>(resolve => setTimeout(resolve, 500)),
                  ]);
                }
                if (signal.aborted) return;
                yield { type: "part.delta", partId: "txt", delta: "done" } as const;
                yield { type: "part.end", partId: "txt" } as const;
                yield { type: "finish", reason: "stop", usage: null } as const;
              },
            };
          },
        }),
      });
      await seedDemoModel(service);
      return { service, close: () => service.close() };
    };

    let stdout = "";
    const code = await runHeadlessCommand(
      parseHeadlessArgs(["run", SurfaceCommand.id, "--data-dir", dataDir]),
      open,
      {
        readStdin: async () => "",
        writeOut: text => { stdout += text; },
        writeErr: () => {},
      },
      new AbortController().signal,
      dataDir,
    );

    expect(code).toBe(0);
    const parsed = JSON.parse(stdout) as { command: string; output: { streamedTexts: string[]; answeredQuestion: boolean; cancelledOnDisconnect: boolean; wokeSleepingSession: boolean } };
    expect(parsed.command).toBe(SurfaceCommand.id);
    expect(parsed.output.answeredQuestion).toBe(true);
    expect(parsed.output.cancelledOnDisconnect).toBe(true);
    expect(parsed.output.wokeSleepingSession).toBe(true);
    expect(parsed.output.streamedTexts.some(text => text.includes("Chunk:Ask first"))).toBe(true);

    expect(declaredByPrompt["Ask first"]).toContain("ask_user");
    expect(declaredByPrompt["No interaction"]).not.toContain("ask_user");
    expect(seenToolOutcomes.some(text => /cancelled/iu.test(text))).toBe(true);
    expect(declaredByPrompt["After drop"]).not.toContain("ask_user");
  });

  it("attaches via local IPC, separates unattended execution intent from desktop workspace interaction, and wakes sleeping sessions", async () => {
    const root = mkdtempSync(join(tmpdir(), "asterism-headless-ipc-"));
    dirs.push(root);
    const dataDir = join(root, "data");
    const ns = pluginNamespace("test.ipc");

    const PingTask = defineHeadlessCommand(ns.name("ping"), {
      kind: "task",
      title: "Ping task",
      description: "Returns a greeting over IPC.",
      input: z.strictObject({ name: z.string() }),
      output: z.strictObject({ greeting: z.string() }),
    });
    const EchoStdio = defineHeadlessCommand(ns.name("echo"), {
      kind: "stdio",
      title: "Echo stdio",
      description: "Bridges stdin/stdout over local IPC.",
    });
    const QuickExitStdio = defineHeadlessCommand(ns.name("quick-exit"), {
      kind: "stdio",
      title: "Quick exit stdio",
      description: "Writes output and exits immediately before stdin closes.",
    });
    const WakeTask = defineHeadlessCommand(ns.name("wake"), {
      kind: "task",
      title: "Wake session",
      description: "Activates a sleeping session via sessions.open and attaches sessions.watch.",
      input: z.strictObject({ sessionId: z.string().min(1) }),
      output: z.strictObject({ lifecycle: z.string(), watched: z.boolean() }),
    });
    const ipcPlugin = definePlugin({
      namespace: ns,
      setup(plugin) {
        return {
          headlessCommands: [
            implementHeadlessCommand(PingTask, async ({ name }) => ({ greeting: `hello ${name}` })),
            implementHeadlessCommand(EchoStdio, async (_input, ctx) => {
              const chunks: Buffer[] = [];
              for await (const chunk of ctx.stdin) {
                chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
              }
              ctx.stdout.write(`ipc:${Buffer.concat(chunks).toString("utf8")}`);
              return 0;
            }),
            implementHeadlessCommand(QuickExitStdio, async (_input, ctx) => {
              ctx.stdout.write("flushed-before-exit\n");
              return 0;
            }),
            implementHeadlessCommand(WakeTask, async ({ sessionId }, ctx) => {
              const summary = plugin.sessions.open(sessionId);
              const watch = plugin.sessions.watch(sessionId, () => {}, { signal: ctx.signal });
              watch.close();
              return { lifecycle: summary.lifecycle, watched: true };
            }),
          ],
        };
      },
    });

    const declaredByPrompt: Record<string, string[]> = {};
    const liveService = new BuiltinApplicationService(dataDir, {
      plugins: [ipcPlugin],
      adapterFactory: (): ModelAdapter => ({
        format: () => "test",
        validate() {},
        prepare(input) {
          const promptTexts = input.messages
            .filter(item => item.kind === "input")
            .flatMap(item => item.parts.flatMap(part => part.kind === "text" ? [part.text] : []));
          const lastPrompt = promptTexts.at(-1) ?? "";
          const key = lastPrompt.includes("Unattended attached") ? "unattended"
            : lastPrompt.includes("Interactive attached") ? "interactive" : "";
          if (key && input.tools.length > 0) declaredByPrompt[key] = input.tools.map(tool => tool.name);
          return {
            async *stream() {
              yield { type: "part.start", part: { id: "t1", kind: "text" } } as const;
              yield { type: "part.delta", partId: "t1", delta: `reply:${key}` } as const;
              yield { type: "part.end", partId: "t1" } as const;
              yield { type: "finish", reason: "stop", usage: null } as const;
            },
          };
        },
      }),
    });
    await seedDemoModel(liveService);
    // Simulate a running desktop host that registers workspace-wide interaction capability.
    const workspaceInteraction = liveService.sessions.registerInteraction({ kind: "workspace" });
    const ipcServer = await startLocalIpcServer(dataDir, liveService);
    cleanups.push(async () => {
      workspaceInteraction.close();
      await ipcServer.close();
      await liveService.close();
    });

    // Verify sleeping session stays sleeping on read-only preview, rejects watch, and wakes via public plugin.sessions.open().
    const created = await liveService.sessions.entries.invoke(ConversationEntry.id, {
      selection: { agent: "general", model: "demo/m1", thinking: null },
    }) as { sessionId: string };
    liveService.sessions.tree.sleep(created.sessionId);
    expect(liveService.sessions.tree.lifecycle(created.sessionId)).toBe("sleeping");
    expect(() => liveService.sessions.watchProgress(created.sessionId, () => {})).toThrow(/not active/u);
    await liveService.sessions.execute({ type: "preview", sessionId: created.sessionId });
    expect(liveService.sessions.tree.lifecycle(created.sessionId)).toBe("sleeping");

    let coldBoots = 0;
    const coldBoot = async () => {
      coldBoots++;
      throw new Error("Should have attached via local IPC instead of cold booting.");
    };

    const runAttached = async (argv: string[], stdinText = "") => {
      let stdout = "";
      const stdin = new PassThrough();
      const outStream = new PassThrough();
      const errStream = new PassThrough();
      outStream.on("data", chunk => { stdout += chunk.toString("utf8"); });
      const codePromise = runHeadlessCommand(
        parseHeadlessArgs(argv),
        coldBoot,
        {
          readStdin: async () => stdinText,
          writeOut: text => { stdout += text; },
          writeErr: () => {},
          stdio: { stdin, stdout: outStream, stderr: errStream },
        },
        new AbortController().signal,
        dataDir,
        dir => connectLocalIpc(dir),
      );
      if (stdinText) stdin.write(stdinText);
      stdin.end();
      const code = await codePromise;
      return { code, stdout };
    };

    const cmds = await runAttached(["commands", "--data-dir", dataDir]);
    expect(cmds.code).toBe(0);
    expect((JSON.parse(cmds.stdout) as Array<{ id: string }>).map(item => item.id)).toEqual(
      expect.arrayContaining([PingTask.id, EchoStdio.id]),
    );

    const wakeRes = await runAttached(["run", WakeTask.id, "--data-dir", dataDir, "--input", JSON.stringify({ sessionId: created.sessionId })]);
    expect(wakeRes.code).toBe(0);
    expect(JSON.parse(wakeRes.stdout)).toEqual({ command: WakeTask.id, output: { lifecycle: "active", watched: true } });

    const taskRes = await runAttached(["run", PingTask.id, "--data-dir", dataDir, "--input", '{"name":"world"}']);
    expect(taskRes.code).toBe(0);
    expect(JSON.parse(taskRes.stdout)).toEqual({ command: PingTask.id, output: { greeting: "hello world" } });

    const stdioRes = await runAttached(["run", EchoStdio.id, "--data-dir", dataDir], "stream-payload");
    expect(stdioRes.code).toBe(0);
    expect(stdioRes.stdout).toBe("ipc:stream-payload");

    // Pre-buffered stdin written before runStdio must not be dropped (run_stdio frame precedes stdin_data).
    {
      let stdout = "";
      const preBuffered = new PassThrough();
      preBuffered.end("pre-buffered-chunk");
      const outStream = new PassThrough();
      outStream.on("data", chunk => { stdout += chunk.toString("utf8"); });
      const code = await runHeadlessCommand(
        parseHeadlessArgs(["run", EchoStdio.id, "--data-dir", dataDir]),
        coldBoot,
        {
          readStdin: async () => "",
          writeOut: text => { stdout += text; },
          writeErr: () => {},
          stdio: { stdin: preBuffered, stdout: outStream, stderr: new PassThrough() },
        },
        new AbortController().signal,
        dataDir,
        dir => connectLocalIpc(dir),
      );
      expect(code).toBe(0);
      expect(stdout).toBe("ipc:pre-buffered-chunk");
    }

    // Early-exit stdio command flushes stdout before exit and pauses open stdin so the CLI does not hang.
    {
      let stdout = "";
      const openStdin = new PassThrough();
      const outStream = new PassThrough();
      outStream.on("data", chunk => { stdout += chunk.toString("utf8"); });
      const code = await runHeadlessCommand(
        parseHeadlessArgs(["run", QuickExitStdio.id, "--data-dir", dataDir]),
        coldBoot,
        {
          readStdin: async () => "",
          writeOut: text => { stdout += text; },
          writeErr: () => {},
          stdio: { stdin: openStdin, stdout: outStream, stderr: new PassThrough() },
        },
        new AbortController().signal,
        dataDir,
        dir => connectLocalIpc(dir),
      );
      expect(code).toBe(0);
      expect(stdout).toBe("flushed-before-exit\n");
      expect(openStdin.isPaused()).toBe(true);
      openStdin.destroy();
    }

    // Structured PluginApiError codes survive across attached IPC just like local execution.
    await expect(runAttached(["run", "nonexistent.plugin/cmd", "--data-dir", dataDir]))
      .rejects.toSatisfy(error => error instanceof PluginApiError && error.code === "not_found");

    // Attached RunConversationCommand defaults to interactive: false (unattended even on a desktop host),
    // while explicit interactive: true opts into the desktop host's workspace interaction provider.
    const unattended = await runAttached([
      "run", RunConversationCommand.id, "--data-dir", dataDir,
      "--input", JSON.stringify({ prompt: "Unattended attached", selection: { agent: "general", model: "demo/m1", thinking: null } }),
    ]);
    expect(unattended.code).toBe(0);
    expect(declaredByPrompt["unattended"]).not.toContain("ask_user");

    const interactiveRun = await runAttached([
      "run", RunConversationCommand.id, "--data-dir", dataDir,
      "--input", JSON.stringify({ prompt: "Interactive attached", interactive: true, selection: { agent: "general", model: "demo/m1", thinking: null } }),
    ]);
    expect(interactiveRun.code).toBe(0);
    expect(declaredByPrompt["interactive"]).toContain("ask_user");

    // Overrides requiring cold boot are rejected clearly when attaching.
    await expect(runAttached(["commands", "--data-dir", dataDir, "--plugin", "/extra"])).rejects.toThrow(/--plugin/u);
    await expect(runAttached(["commands", "--data-dir", dataDir, "--no-user-skills"])).rejects.toThrow(/--no-user-skills/u);
    expect(coldBoots).toBe(0);
  });
});
