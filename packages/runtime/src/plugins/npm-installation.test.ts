import { afterEach, expect, test } from "vitest";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "yaml";
import { NpmInstallations, blockedBuilds, resolvedPreview, type ManagedNpmSource } from "./npm-installation.ts";
import { collectManagedInstallations } from "./npm-records.ts";
import { channelVersion } from "./npm-channel.ts";
import type { NpmProcess, NpmProcessResult } from "./npm-process.ts";

const directories: string[] = [];
function temporary() { const root = mkdtempSync(join(tmpdir(), "asterism-npm-")); directories.push(root); return root; }
afterEach(() => { for (const root of directories.splice(0)) rmSync(root, { recursive: true, force: true }); });
function previewFixture(directory: string) {
  writeFileSync(join(directory, "pnpm-lock.yaml"), "packages:\n  test-plugin@2.0.0:\n    resolution:\n      integrity: sha512-registry-integrity\n");
  return ok;
}
const ok: NpmProcessResult = { code: 0, stdout: "", stderr: "" };
const release = { ...ok, stdout: '{"version":"2.0.0"}' };
function installed(directory: string, options: { version?: string; id?: string; missingArtifact?: boolean } = {}) {
  const root = join(directory, "node_modules/test-plugin"); mkdirSync(join(root, "dist"), { recursive: true });
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "test-plugin", version: options.version ?? "2.0.0", asterism: { id: options.id ?? "test.plugin", displayName: "Test" } }));
  if (!options.missingArtifact) writeFileSync(join(root, "dist/artifact.json"), JSON.stringify({ format: 2, id: options.id ?? "test.plugin", public: { runtime: {}, renderer: {} }, imports: { runtime: [], renderer: [] }, stylesheets: [] }));
  writeFileSync(join(directory, "pnpm-lock.yaml"), "packages:\n  test-plugin@2.0.0:\n    resolution:\n      integrity: sha512-registry-integrity\n");
  return root;
}
function fixture(install: NpmProcess["run"]) {
  const root = temporary();
  const selections: ManagedNpmSource[] = [];
  const manager = new NpmInstallations({ npmRoot: root, process: { run: async (args, ...rest) => args[0] === "view" ? release : args.includes("--lockfile-only") ? previewFixture(rest[0]) : install(args, ...rest) }, publish(source) { selections.push(source); } });
  manager.preview("test-plugin");
  return { root, manager, selections };
}

test("preview follows next even when lower, and only an absent next selects latest", () => {
  const releases = { latest: "2.0.0", next: "1.9.0" };
  expect(channelVersion(releases, "next")).toBe("1.9.0");
  expect(channelVersion({ latest: "2.0.0" }, "next")).toBe("2.0.0");
  expect(channelVersion({ next: "3.0.0" }, "latest")).toBeNull();
  expect(channelVersion(releases, "latest")).toBe("2.0.0");
});

test("a superseded preview and a closed installer release their unselected plans", async () => {
  const { manager, root } = fixture(async () => ok);
  await manager.settled();
  const plans = () => readdirSync(join(root, "installations"));
  const first = plans()[0]!;
  const obsolete = manager.snapshot()!.id;
  manager.preview("test-plugin");
  await manager.settled();
  manager.discard(obsolete);
  expect(manager.snapshot()?.phase).toBe("preview");
  expect(plans()).toHaveLength(1);
  expect(plans()).not.toContain(first);
  manager.discard(manager.snapshot()!.id);
  expect(plans()).toEqual([]);
  manager.preview("test-plugin");
  await manager.settled();
  await manager.close();
  expect(plans()).toEqual([]);
});
test("resolved preview requires the exact dependency written by pnpm and its integrity", () => {
  expect(resolvedPreview(JSON.stringify({ dependencies: { "@team/plugin": "1.10.0" } }), "packages:\n  '@team/plugin@1.10.0':\n    resolution:\n      integrity: sha512-expected\n", "@team/plugin")).toEqual({ name: "@team/plugin", version: "1.10.0", integrity: "sha512-expected" });
  expect(() => resolvedPreview(JSON.stringify({ dependencies: { "test-plugin": "^1.0.0" } }), "packages: {}", "test-plugin")).toThrow();
  const manager = new NpmInstallations({ npmRoot: temporary(), publish() {} });
  for (const spec of ["--registry=private", "./plugin", "test-plugin@1.0.0", "@team/plugin@next", "test-plugin@^1"])
    expect(() => manager.preview(spec)).toThrow();
});

test("blocked build paths retain exact versions while deduplicating peer variants", () => {
  expect(blockedBuilds("ignoredBuilds:\n  - '@team/native@1.2.3(peer@1.0.0)'\n  - '@team/native@1.2.3(peer@2.0.0)'\n  - 'native@4.0.0'\n")).toEqual(["@team/native@1.2.3", "native@4.0.0"]);
});

test("a successful validated installation publishes exact identity but leaves active old files intact", async () => {
  let directory = "";
  const { root, manager, selections } = fixture(async (_args, cwd) => { directory = cwd; installed(cwd); return ok; });
  const old = join(root, "installations/11111111-1111-4111-8111-111111111111"); mkdirSync(old, { recursive: true }); writeFileSync(join(old, "active"), "still running");
  await manager.settled(); manager.install(manager.snapshot()!.id); await manager.settled();
  expect(selections).toEqual([{ kind: "npm", name: "test-plugin", version: "2.0.0", installation: directory.split(/[\\/]/u).at(-1) }]);
  expect(readFileSync(join(old, "active"), "utf8")).toBe("still running");
  expect(JSON.parse(readFileSync(join(directory, "package.json"), "utf8"))).toEqual({ private: true, dependencies: { "test-plugin": "2.0.0" } });
  expect(manager.snapshot()?.phase).toBe("succeeded");
});

for (const failure of ["process", "artifact", "version", "plugin-id", "listing-id", "integrity", "publish"] as const) {
  test(`${failure} failure does not replace the selection and removes only the failed staging project`, async () => {
    let directory = "";
    const root = temporary(); const active = join(root, "active"); mkdirSync(active); writeFileSync(join(active, "data"), "retained");
    let selected = "old-installation";
    const manager = new NpmInstallations({ npmRoot: root, process: { async run(args, cwd) {
      if (args[0] === "view") return release;
      if (args.includes("--lockfile-only")) return previewFixture(cwd);
      directory = cwd;
      if (failure === "process") return { code: 1, stdout: "", stderr: "Registry unavailable" };
      installed(cwd, { missingArtifact: failure === "artifact", version: failure === "version" ? "1.0.0" : undefined, id: failure === "plugin-id" ? "different.plugin" : undefined });
      if (failure === "integrity") writeFileSync(join(cwd, "pnpm-lock.yaml"), "packages:\n  test-plugin@2.0.0:\n    resolution:\n      integrity: sha512-different\n");
      return ok;
    } }, publish(source) { if (failure === "publish") throw new Error("Duplicate plugin identity"); selected = source.installation; } });
    manager.preview("test-plugin", failure === "listing-id" ? null : { source: "test-plugin@1.0.0", name: "test-plugin", id: "test.plugin", version: "1.0.0", installation: "11111111-1111-4111-8111-111111111111" }, failure === "listing-id" ? "another.plugin" : undefined); await manager.settled();
    manager.install(manager.snapshot()!.id); await manager.settled();
    expect(manager.snapshot()?.phase).toBe("failed"); expect(selected).toBe("old-installation");
    expect(existsSync(directory)).toBe(false); expect(readFileSync(join(active, "data"), "utf8")).toBe("retained");
    if (failure === "publish") expect(readdirSync(join(root, "records"))).toEqual([]);
  });
}

test("script approval persists exact allowBuilds and resumes only after an explicit decision", async () => {
  let directory = "", attempts = 0;
  const { manager, selections } = fixture(async (args, cwd) => {
    directory = cwd; attempts++;
    if (attempts === 3) expect(args).toContain("--frozen-lockfile");
    mkdirSync(join(cwd, "node_modules"), { recursive: true });
    if (attempts === 1) {
      writeFileSync(join(cwd, "node_modules/.modules.yaml"), "ignoredBuilds:\n  - native@1.0.0\n");
      return { code: 1, stdout: "ERR_PNPM_IGNORED_BUILDS", stderr: "" };
    }
    expect(parse(readFileSync(join(cwd, "pnpm-workspace.yaml"), "utf8"))).toMatchObject({ allowBuilds: { "native@1.0.0": true }, strictDepBuilds: true });
    writeFileSync(join(cwd, "node_modules/.modules.yaml"), "ignoredBuilds: []\n"); installed(cwd); return ok;
  });
  await manager.settled(); const id = manager.snapshot()!.id; manager.install(id); await manager.settled();
  expect(manager.snapshot()).toMatchObject({ phase: "awaiting-approval", blockedBuilds: ["native@1.0.0"] });
  expect(attempts).toBe(1); expect(selections).toEqual([]);
  expect(() => manager.approve(id, ["unreviewed@1.0.0"])).toThrow();
  manager.approve(id, ["native@1.0.0"]); await manager.settled();
  expect(selections).toHaveLength(1); expect(existsSync(directory)).toBe(true); expect(manager.snapshot()?.phase).toBe("succeeded");
  const previous = selections[0]!; const oldDirectory = directory;
  manager.preview("test-plugin", { source: "test-plugin@2.0.0", name: "test-plugin", id: "test.plugin", installation: previous.installation, version: previous.version });
  await manager.settled(); manager.install(manager.snapshot()!.id); await manager.settled();
  expect(selections).toHaveLength(2); expect(selections[1]!.installation).not.toBe(previous.installation);
  expect(manager.snapshot()?.phase).toBe("succeeded"); expect(existsSync(oldDirectory)).toBe(true);
});

test("cancellation waits for owned work to settle before removing staging files", async () => {
  let started!: () => void, finish!: () => void, directory = "";
  const ready = new Promise<void>(resolve => { started = resolve; });
  const finished = new Promise<void>(resolve => { finish = resolve; });
  const { manager, selections } = fixture(async (_args, cwd, signal) => { directory = cwd; started(); await finished; signal.throwIfAborted(); return ok; });
  await manager.settled(); const id = manager.snapshot()!.id; manager.install(id); await ready;
  manager.discard(id);
  expect(manager.snapshot()?.phase).toBe("installing");
  manager.cancel(id); expect(manager.snapshot()?.phase).toBe("cancelling"); expect(existsSync(directory)).toBe(true);
  finish(); await manager.settled(); expect(manager.snapshot()?.phase).toBe("cancelled"); expect(existsSync(directory)).toBe(false); expect(selections).toEqual([]);
});

test("fresh-start collection only reclaims marked application installations, retaining selections and external material", () => {
  const root = temporary();
  const selected = "11111111-1111-4111-8111-111111111111", old = "22222222-2222-4222-8222-222222222222", external = "33333333-3333-4333-8333-333333333333";
  for (const name of [selected, old, external, "user-directory"]) {
    mkdirSync(join(root, "installations", name), { recursive: true });
    if (name !== external) writeFileSync(join(root, "installations", name, "asterism-installation.json"), "{}");
  }
  for (const id of [old, selected, external]) {
    mkdirSync(join(root, "records", id), { recursive: true });
    if (id !== external) writeFileSync(join(root, "records", id, "asterism-installation.json"), "{}");
  }
  collectManagedInstallations(root, new Set([selected]));
  expect(readdirSync(join(root, "records")).sort()).toEqual([selected, external]);
  expect(existsSync(join(root, "installations", old))).toBe(false);
  for (const name of [selected, external, "user-directory"]) expect(existsSync(join(root, "installations", name))).toBe(true);
});
