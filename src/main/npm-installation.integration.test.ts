import { expect, test } from "vitest";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { once } from "node:events";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NpmInstallations } from "@asterism-app/runtime/plugins/npm-installation.ts";
import { createNpmProcess } from "@asterism-app/runtime/plugins/npm-process.ts";
import { artifactRoots, buildPackages, PackageList, rendererImportMap } from "@asterism-app/runtime/plugins/packages.ts";
import { applicationStorage } from "@asterism-app/runtime/shared/application.ts";
import { resolvePluginUrl } from "@asterism-app/runtime/shared/artifact-url.ts";
import { pluginAsset } from "./static-assets.ts";

/** Opt-in smoke test of the shipped process boundary, not the installer state machine. */
test("bundled pnpm freezes the reviewed plan, gates scripts and serves installed assets without system Node or npm", async () => {
  const npmCli = process.env.npm_execpath;
  if (!npmCli) throw new Error("Run through npm run test:plugin-install so npm_execpath identifies the npm CLI.");
  const root = mkdtempSync(join(tmpdir(), "asterism-npm-registry-"));
  const archives = new Map<string, Buffer>();
  const manifests = new Map<string, {
    name: string; "dist-tags": Record<string, string>; versions: Record<string, unknown>; time: Record<string, string>;
  }>();
  const server = createServer((request, response) => {
    const path = decodeURIComponent(new URL(request.url!, "http://localhost").pathname);
    if (archives.has(path)) { response.setHeader("content-type", "application/octet-stream"); response.end(archives.get(path)); return; }
    const [, name, version] = path.split("/");
    const pkg = manifests.get(name);
    const manifest = version ? pkg?.versions[version] : pkg;
    if (!manifest) { response.writeHead(404); response.end(JSON.stringify({ error: "not_found" })); return; }
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify(manifest));
  });
  let manager: NpmInstallations | undefined;
  try {
    server.listen(0, "127.0.0.1"); await once(server, "listening");
    const address = server.address(); if (!address || typeof address === "string") throw new Error("Expected local test registry port.");
    const registry = `http://127.0.0.1:${address.port}`;
    // Only fixture creation uses npm. The installer runs with an isolated PATH below.
    const pack = (name: string, metadata: Record<string, unknown>, files: Record<string, string>, tag = "latest", version = "1.0.0") => {
      const work = join(root, name, version); const directory = join(work, "package"); mkdirSync(directory, { recursive: true });
      const manifest = { name, version, ...metadata };
      writeFileSync(join(directory, "package.json"), JSON.stringify(manifest));
      for (const [path, value] of Object.entries(files)) { mkdirSync(join(directory, path, ".."), { recursive: true }); writeFileSync(join(directory, path), value); }
      const stdout = execFileSync(process.execPath, [
        npmCli, "pack", "--ignore-scripts", "--offline", "--json", "--pack-destination", work, "--cache", join(root, "npm-cache"),
      ], { cwd: directory, encoding: "utf8" });
      const [packed] = Object.values(JSON.parse(stdout)) as Array<{ filename: string }>;
      const bytes = readFileSync(join(work, packed!.filename));
      const route = `/files/${name}-${version}.tgz`; archives.set(route, bytes);
      const integrity = `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
      if (!manifests.has(name)) manifests.set(name, { name, "dist-tags": {}, versions: {}, time: {} });
      const pkg = manifests.get(name)!;
      pkg["dist-tags"][tag] = version;
      pkg.versions[version] = { ...manifest, dist: { tarball: registry + route, integrity } };
      pkg.time[version] = "2020-01-01T00:00:00.000Z";
      return integrity;
    };
    pack("preview-only", {}, {}, "next");
    pack("both-channels", {}, {}, "latest", "2.0.0");
    pack("both-channels", {}, {}, "next", "1.9.0");
    const nativeIntegrity = pack("fixture-native", { scripts: { install: `node -e "require('node:fs').writeFileSync('script-built.txt', 'approved')"` } }, {});
    const style = `renderer/assets#%/${"long-directory/".repeat(7)}插件 styles.css`;
    const renderer = `renderer/entry#%23${process.platform === "win32" ? "" : "?"}.mjs`;
    const pluginIntegrity = pack("fixture-plugin", {
      asterism: { id: "fixture.plugin", displayName: "Fixture" },
      dependencies: { "fixture-native": "1.0.0" },
      peerDependencies: { "@fixture/host-api": "^3.0.0" },
    }, {
      "dist/artifact.json": JSON.stringify({ format: 2, id: "fixture.plugin", runtime: "runtime.mjs",
        public: { runtime: {}, renderer: { "fixture-plugin": renderer } }, imports: { runtime: [], renderer: [] }, stylesheets: [style], renderer }),
      [`dist/${style}`]: ".test { color: red; }",
      [`dist/${renderer}`]: "export default {};",
      "dist/runtime.mjs": "throw new Error('Installation must never import plugin code');\n",
    });
    const home = join(root, "home"), temp = join(root, "tmp"), systemBin = join(root, "system-bin");
    for (const directory of [home, temp, systemBin]) mkdirSync(directory);
    if (process.platform !== "win32") symlinkSync("/bin/sh", join(systemBin, "sh"));
    // Metadata survives a store change, so isolate config and cache for every pnpm command, including preview.
    const env: NodeJS.ProcessEnv = {
      PATH: systemBin, ELECTRON_RUN_AS_NODE: "1", HOME: home, USERPROFILE: home,
      TMPDIR: temp, TMP: temp, TEMP: temp,
      XDG_CONFIG_HOME: join(root, "config"), XDG_CACHE_HOME: join(root, "cache"),
      XDG_DATA_HOME: join(root, "data"), XDG_STATE_HOME: join(root, "state"),
      npm_config_userconfig: join(home, ".npmrc"), npm_config_globalconfig: join(home, "global.npmrc"),
      ...(process.platform === "win32" ? { SystemRoot: process.env.SystemRoot, ComSpec: process.env.ComSpec,
        PATHEXT: process.env.PATHEXT, APPDATA: home, LOCALAPPDATA: home } : {}),
    };
    const executable = createRequire(import.meta.url)("electron") as string;
    const owned = createNpmProcess(undefined, { executable, env });
    let installation: string | undefined;
    const flags = [`--registry=${registry}`, `--store-dir=${join(root, "store")}`, "--config.fetch-retries=0", "--config.update-notifier=false"];
    const npmRoot = join(root, "managed");
    const list = new PackageList(join(root, "plugins.json"));
    manager = new NpmInstallations({ npmRoot, channel: "next",
      process: { run(args, cwd, ...rest) {
        if (args[0] === "install") installation = cwd;
        return owned.run([...args, ...flags], cwd, ...rest);
      } },
      publish(source, target, id) { list.selectValidated(source, id, npmRoot, target ? { replace: target.source } : {}); },
    });
    manager.preview("preview-only"); await manager.settled();
    expect(manager.snapshot(), JSON.stringify(manager.snapshot())).toMatchObject({ phase: "preview", preview: { name: "preview-only", version: "1.0.0" } });
    manager.preview("both-channels"); await manager.settled();
    expect(manager.snapshot(), JSON.stringify(manager.snapshot())).toMatchObject({ phase: "preview", preview: { name: "both-channels", version: "1.9.0" } });
    manager.preview("fixture-plugin"); await manager.settled();
    expect(manager.snapshot(), JSON.stringify(manager.snapshot())).toMatchObject({ phase: "preview", preview: { name: "fixture-plugin", version: "1.0.0" } });
    // Registry metadata can disappear after review. Only the selected tarballs remain available.
    const metadata = new Map(manifests);
    manifests.clear();
    const id = manager.snapshot()!.id; manager.install(id); await manager.settled();
    expect(manager.snapshot(), JSON.stringify(manager.snapshot())).toMatchObject({ phase: "awaiting-approval", blockedBuilds: ["fixture-native@1.0.0"] });
    if (!installation) throw new Error("Missing installation directory.");
    const scriptMarker = join(installation, "node_modules/.pnpm/fixture-native@1.0.0/node_modules/fixture-native/script-built.txt");
    expect(existsSync(scriptMarker)).toBe(false);
    manager.approve(id, ["fixture-native@1.0.0"]); await manager.settled();
    expect(manager.snapshot(), JSON.stringify(manager.snapshot())).toMatchObject({ phase: "succeeded" });
    expect(readFileSync(scriptMarker, "utf8")).toBe("approved");

    const packages = await buildPackages(list, npmRoot);
    const roots = artifactRoots(packages);
    const [plugin] = packages;
    const asset = (url: URL) => pluginAsset(roots[url.hostname], url.pathname.slice(1), false);
    const css = await asset(new URL(resolvePluginUrl(plugin.stylesheets[0], true)));
    expect(css.headers.get("content-type")).toMatch(/^text\/css/);
    expect(await css.text()).toBe(".test { color: red; }");
    const entry = resolvePluginUrl(plugin.renderer!, true);
    expect(rendererImportMap(packages)["fixture-plugin"]).toBe(entry);
    const js = await asset(new URL(entry));
    expect(js.headers.get("content-type")).toMatch(/^text\/javascript/);
    expect(await js.text()).toBe("export default {};");
    for (const [key, value] of metadata) manifests.set(key, value);

    // Reinstalling against a saved pnpm 10 record (lockfileVersion 9.0 + workspace approvals) succeeds with --frozen-lockfile.
    const legacyId = "11111111-1111-4111-8111-111111111111";
    const legacyRecord = join(npmRoot, applicationStorage.pluginInstallationRecordsDirectory, legacyId);
    mkdirSync(legacyRecord, { recursive: true });
    writeFileSync(join(legacyRecord, "asterism-installation.json"), JSON.stringify({
      installation: legacyId, pluginId: "fixture.plugin",
      package: { name: "fixture-plugin", version: "1.0.0", description: null, integrity: pluginIntegrity },
    }));
    writeFileSync(join(legacyRecord, "package.json"), JSON.stringify({ private: true, dependencies: { "fixture-plugin": "1.0.0" } }));
    writeFileSync(join(legacyRecord, "pnpm-workspace.yaml"), "allowBuilds:\n  fixture-native@1.0.0: true\nstrictDepBuilds: true\ndangerouslyAllowAllBuilds: false\n");
    writeFileSync(join(legacyRecord, "pnpm-lock.yaml"), [
      "lockfileVersion: '9.0'",
      "settings:",
      "  autoInstallPeers: true",
      "  excludeLinksFromLockfile: false",
      "importers:",
      "  .:",
      "    dependencies:",
      "      fixture-plugin:",
      "        specifier: 1.0.0",
      "        version: 1.0.0",
      "packages:",
      "  fixture-native@1.0.0:",
      `    resolution: {integrity: ${nativeIntegrity}}`,
      "  fixture-plugin@1.0.0:",
      `    resolution: {integrity: ${pluginIntegrity}}`,
      "snapshots:",
      "  fixture-native@1.0.0: {}",
      "  fixture-plugin@1.0.0:",
      "    dependencies:",
      "      fixture-native: 1.0.0",
      "",
    ].join("\n"));
    installation = undefined;
    manager.preview("fixture-plugin", {
      source: "fixture-plugin@1.0.0", name: "fixture-plugin", id: "fixture.plugin", installation: legacyId, version: "1.0.0",
    });
    await manager.settled();
    expect(manager.snapshot(), JSON.stringify(manager.snapshot())).toMatchObject({ phase: "preview", preview: { name: "fixture-plugin", version: "1.0.0" } });
    manager.install(manager.snapshot()!.id); await manager.settled();
    expect(manager.snapshot(), JSON.stringify(manager.snapshot())).toMatchObject({ phase: "succeeded" });
    if (!installation) throw new Error("Missing restored installation directory.");
    expect(readFileSync(join(installation, "node_modules/.pnpm/fixture-native@1.0.0/node_modules/fixture-native/script-built.txt"), "utf8")).toBe("approved");
  } finally {
    await manager?.close();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    rmSync(root, { recursive: true, force: true });
  }
}, 60_000);
