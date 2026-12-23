import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, symlinkSync, chmodSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as runtimeModules from "@asterism-app/runtime/plugins/loader.ts";
import { BuiltinApplicationService as ApplicationService } from "../testing.ts";
import { AgentCapabilities } from "@asterism-app/runtime/execution/capabilities.ts";
import { executeCoreBatch } from "@asterism-app/runtime/execution/core.ts";
import type { Json, ToolOutcome } from "@asterism-app/runtime/shared/model.ts";
import { textReadSchema, textReplaceSchema } from "@asterism-app/builtin-api/contracts";
import { readTextFile, commitTextFile } from "./text-io.ts";
import { writableTarget } from "./paths.ts";
import { pluginNamespace, type ToolCallInput } from "@asterism-app/sdk/contracts";
import { definePlugin, type PluginContext } from "@asterism-app/sdk/runtime";
import { DirectoryList } from "./contract.ts";

vi.mock("node:fs/promises", async importOriginal => {
  const actual = await importOriginal<typeof fs>();
  return { ...actual, rename: vi.fn(actual.rename) };
});
const roots: string[] = [];
const services: ApplicationService[] = [];
afterEach(async () => {
  for (const service of services.splice(0)) await service.close();
  vi.restoreAllMocks();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
function setup() {
  const root = mkdtempSync(join(tmpdir(), "builtin-text-")); roots.push(root);
  const directory = join(root, "directory"), outside = join(root, "outside");
  mkdirSync(directory); mkdirSync(outside);
  const resource = { id: "directory", kind: "asterism.builtin/directory", title: "Directory", data: { path: directory } };
  let modules!: ReturnType<typeof runtimeModules.loadPlugins>;
  const createModules = runtimeModules.loadPlugins;
  const capture = vi.spyOn(runtimeModules, "loadPlugins").mockImplementation((...args) => {
    modules = createModules(...args); return modules;
  });
  let consumer!: PluginContext;
  const service = new ApplicationService(join(root, "host"), { plugins: [definePlugin({
    namespace: pluginNamespace("test.directory-files"), setup(plugin) { consumer = plugin; return {}; },
  })] }); services.push(service);
  capture.mockRestore();
  const sessionId = service.sessions.tree.create("Files");
  for (const object of [resource, { ...resource, id: "other", title: "Other resource" }]) service.sessions.tree.appendToTimeline(sessionId, {
    contract: "resource_created", source: null, recipient: null, model: null,
    data: { id: object.id, type: object.kind, title: object.title, data: object.data },
  });
  const caller = { ref: { sessionId, id: resource.id, kind: resource.kind }, title: resource.title };
  const capabilities = new AgentCapabilities(modules.resources, modules.tools, [resource], () => true, caller);
  const invoke = async (name: string, input: ToolCallInput) => {
    const results: ToolOutcome[] = [];
    await executeCoreBatch([{ callId: "call", name, input }], capabilities, new AbortController().signal, (_call, outcome) => results.push(outcome));
    return results[0];
  };
  const call = (tool: string, target: Json, args: Json = {}) =>
    invoke("resource_call", { kind: "structured", value: { resource_id: resource.id, tool, target, args } });
  const write = (text: string) => invoke("resource_call_text", { kind: "freeform", text: `${resource.id} write\n${text}` });
  return { root, directory, outside, resource, modules, call, write, caller, consumer };
}

// Verify authorization, batch failure, and atomic writes in real temporary directories at the execution boundary, avoiding user files.
describe("Directory text tools", () => {
  it("lists file addresses without capturing bytes and resolves changed or deleted files only when consumed", async () => {
    const { directory, call, consumer } = setup();
    mkdirSync(join(directory, "reports"));
    const file = join(directory, "reports", "report.bin");
    writeFileSync(file, "original");
    const result = await call("list", { path: "reports" });
    const ref = DirectoryList.schema.parse(result.data).entries[0]!.ref!;
    expect(ref.locator).toEqual({ path: join("reports", "report.bin") });
    expect(result.model).toEqual([{ kind: "text", text: expect.stringContaining(`FileRef for each file entry: source=${JSON.stringify(ref.source)}`) }]);
    writeFileSync(file, "updated");
    const chunks: Uint8Array[] = [];
    for await (const chunk of consumer.files.open(ref)) chunks.push(chunk);
    expect(Buffer.concat(chunks).toString()).toBe("updated");
    rmSync(file);
    await expect((async () => { for await (const _chunk of consumer.files.open(ref)) {} })())
      .rejects.toMatchObject({ code: "not_found", reason: "path_not_found" });
  });
  it("Failed edit batches write nothing; successful writes preserve permissions and leave no staging files", async () => {
    const { directory, call } = setup(), file = join(directory, "text.txt");
    writeFileSync(file, "a\nb\nc"); chmodSync(file, 0o755);
    const read = textReadSchema.strip().parse((await call("read", { path: "text.txt" })).data);
    const anchor = (i: number) => ({ line: read.rows[i].line, hash: read.rows[i].hash! });
    expect(await call("edit", { path: "text.txt" }, { edits: [
      { op: "replace", anchor: anchor(0), body: ["A"] }, { op: "replace", anchor: { line: 2, hash: "0000" }, body: ["B"] },
    ] })).toMatchObject({ kind: "rejected", error: { code: "anchor_mismatch" } });
    expect(readFileSync(file, "utf8")).toBe("a\nb\nc");
    expect(await call("edit", { path: "text.txt" }, { edits: [{ op: "replace", anchor: anchor(1), body: ["B"] }] })).toMatchObject({ kind: "succeeded" });
    expect(readFileSync(file, "utf8")).toBe("a\nB\nc");
    expect(statSync(file).mode & 0o777).toBe(0o755);
    expect(readdirSync(directory)).toEqual(["text.txt"]);
  });

  it("write creates parent directories and empty files, and overwrites or empties actual files", async () => {
    const { directory, write } = setup(), file = join(directory, "nested/my text.txt");
    expect(await write("path nested/my text.txt\n--\n")).toMatchObject({ kind: "succeeded", data: { created: true } });
    expect(readFileSync(file, "utf8")).toBe("");
    const body = "\n  正文\r\n--\npath literal  \r\n";
    expect(await write(`path nested/my text.txt\r\n--\r\n${body}`)).toMatchObject({ kind: "succeeded", data: { created: false } });
    expect(readFileSync(file, "utf8")).toBe(body);
    expect(await write("path nested/my text.txt\n--\n")).toMatchObject({ kind: "succeeded" });
    expect(readFileSync(file, "utf8")).toBe("");
  });

  it("rejects a missing path, duplicate parameters or an unfinished delimiter before overwriting", async () => {
    const { directory, write } = setup(), file = join(directory, "keep.txt");
    writeFileSync(file, "keep");
    for (const input of ["--\nnew", "path keep.txt\npath other.txt\n--\nnew", "path keep.txt\n--"]) {
      expect(await write(input)).toMatchObject({ kind: "rejected", error: { code: "invalid_arguments" } });
    }
    expect(readFileSync(file, "utf8")).toBe("keep");
  });

  it("replacement commits the reported text and returns anchors usable by directory edit", async () => {
    const { directory, call } = setup(), file = join(directory, "replace.txt");
    writeFileSync(file, "old\r\nkeep\nold");
    const result = await call("replace", { path: "replace.txt" }, { find: "old", replace: "new" });
    expect(result.kind).toBe("succeeded");
    const data = textReplaceSchema.strip().parse(result.data);
    expect(data.matches).toBe(2);
    expect(readFileSync(file, "utf8")).toBe("new\r\nkeep\nnew");
    const row = data.anchors[1];
    expect(await call("edit", { path: "replace.txt" }, {
      edits: [{ op: "replace", anchor: { line: row.line, hash: row.hash }, body: ["last"] }],
    })).toMatchObject({ kind: "succeeded" });
    expect(readFileSync(file, "utf8")).toBe("new\r\nkeep\nlast");
  });

  it("File I/O rejects binary data and directories, and writes through internal links affect the real file", async () => {
    const { directory, call, write } = setup();
    const file = join(directory, "inside.txt");
    writeFileSync(file, "inside"); symlinkSync(file, join(directory, "alias.txt"));
    expect(await write("path alias.txt\n--\nupdated")).toMatchObject({ kind: "succeeded" });
    expect(readFileSync(file, "utf8")).toBe("updated");
    writeFileSync(join(directory, "binary"), Buffer.from([0xff, 0x00]));
    const unsupported = { kind: "rejected", error: { code: "unsupported_text" } };
    expect(await call("read", { path: "binary" })).toMatchObject(unsupported);
    expect(await write("path binary\n--\nx")).toMatchObject(unsupported);
    expect(await call("read", { path: "." })).toMatchObject({ kind: "failed", error: { code: "not_file" } });
  });

  it("see identifies images by file headers and delivers file parts to the model; nonimages are rejected without relying on extensions", async () => {
    const { directory, call } = setup();
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jX1kAAAAASUVORK5CYII=", "base64");
    writeFileSync(join(directory, "shot.dat"), png);
    writeFileSync(join(directory, "fake.png"), "not an image");
    const seen = await call("see", { path: "shot.dat" });
    expect(seen).toMatchObject({ kind: "succeeded", data: { path: "shot.dat", mediaType: "image/png", size: png.length } });
    expect(seen!.model).toMatchObject([{ kind: "text" }, { kind: "file", mediaType: "image/png", filename: "shot.dat" }]);
    expect(await call("see", { path: "fake.png" })).toMatchObject({ kind: "rejected", error: { code: "unsupported_image" } });
  });

  it("reports an oversized see result as an image limit failure rather than an unclassified filesystem error", async () => {
    const { directory, call } = setup();
    const path = join(directory, "large.gif");
    writeFileSync(path, Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", "base64"));
    await fs.truncate(path, 8 * 1024 * 1024 + 1);
    expect(await call("see", { path: "large.gif" })).toMatchObject({ kind: "failed", error: { code: "file_too_large" } });
  });

  // Native text tools use later-write-wins semantics: this commit overwrites external writes made after the read.
  it("Overwrites external writes made after preparation", async () => {
    const { directory } = setup();
    const signal = new AbortController().signal;
    const file = join(directory, "text.txt");
    writeFileSync(file, "initial");
    const selected = await writableTarget(directory, "text.txt");
    const before = await readTextFile(selected.path, signal);
    writeFileSync(file, "external");
    await commitTextFile(selected.path, before, "ours", signal);
    expect(readFileSync(file, "utf8")).toBe("ours");
    expect(readdirSync(directory)).toEqual(["text.txt"]);
  });

  // Atomic replacement with rename: failure preserves the target's original content and has a known failure outcome.
  it("Replacement failure preserves the target and cleans up staging", async () => {
    const { directory, write } = setup();
    writeFileSync(join(directory, "text.txt"), "initial");
    vi.mocked(fs.rename).mockRejectedValueOnce(Object.assign(new Error("I/O failure"), { code: "EIO" }));
    expect(await write("path text.txt\n--\nours")).toMatchObject({ kind: "failed" });
    expect(readFileSync(join(directory, "text.txt"), "utf8")).toBe("initial");
    expect(readdirSync(directory)).toEqual(["text.txt"]);
  });
});
