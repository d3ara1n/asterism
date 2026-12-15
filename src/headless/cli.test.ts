import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { defineEntry, pluginNamespace } from "@asterism-app/sdk/contracts";
import { definePlugin, implementEntry } from "@asterism-app/sdk/runtime";
import { ConversationEntry } from "@asterism-app/builtin-api/contracts";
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

describe("Headless Entry execution and host interactive boundary", () => {
  it("uses the default data directory when --data-dir is omitted, resolves sole-entry plugin shorthand, and runs ConversationEntry without restricting native tools", async () => {
    const ns = pluginNamespace("test.custom-entry");
    const CustomEntry = defineEntry(ns.name("solo"), {
      title: "Solo entry",
      description: "Return doubled count.",
      input: z.strictObject({ n: z.number().int() }),
      output: z.strictObject({ doubled: z.number().int() }),
    });
    const customPlugin = definePlugin({
      namespace: ns,
      setup() {
        return {
          entries: [implementEntry(CustomEntry, async ({ n }, ctx) => {
            expect(ctx.wait).toBe(true);
            return { doubled: n * 2 };
          })],
        };
      },
    });

    let declaredTools: string[] = [];
    const dataDir = tempDir("asterism-headless-test-");
    const service = new BuiltinApplicationService(dataDir, {
      interactive: false,
      plugins: [customPlugin],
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

    const openedDirs: string[] = [];
    const openMock = async (options: { dataDir: string; plugins: readonly string[] }) => {
      openedDirs.push(options.dataDir);
      return { service, close: async () => {} };
    };

    // 1. Omitting --data-dir uses the supplied standard default data directory, and plugin shorthand resolves sole entry.
    const out1: string[] = [];
    const code1 = await runHeadlessCommand(
      parseHeadlessArgs(["run", "test.custom-entry", "--input", '{"n":21}']),
      openMock,
      { readStdin: async () => "", writeOut: text => { out1.push(text); }, writeErr: () => {} },
      new AbortController().signal,
      dataDir,
    );
    expect(code1).toBe(0);
    expect(openedDirs[0]).toBe(dataDir);
    expect(JSON.parse(out1.join(""))).toEqual({
      entry: CustomEntry.id,
      output: { doubled: 42 },
    });

    // 2. Builtin ConversationEntry runs to completion in headless mode with ask_user hidden and native tools preserved.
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
});
