import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const outArgIndex = process.argv.indexOf("--out");
const outDir = resolve(outArgIndex >= 0 && process.argv[outArgIndex + 1] ? process.argv[outArgIndex + 1]! : join(root, "dist", "headless"));

function packageNameOf(specifier: string): string | null {
  if (!specifier || specifier.startsWith(".") || specifier.startsWith("/") || specifier.startsWith("node:") || specifier.startsWith("http:") || specifier.startsWith("https:")) return null;
  if (specifier.startsWith("@")) {
    const parts = specifier.split("/");
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : null;
  }
  return specifier.split("/")[0] ?? null;
}

function traceHeadlessClosure(entries: readonly string[]): { files: string[]; externals: Set<string> } {
  const visited = new Set<string>();
  const externals = new Set<string>();
  const queue = [...entries];
  while (queue.length) {
    const file = queue.shift()!;
    if (visited.has(file)) continue;
    if (!existsSync(file)) throw new Error(`Missing built headless asset: ${file}`);
    visited.add(file);
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(/(?:from\s+|import\(|import\.meta\.resolve\(|new URL\()["']([^"']+)["']/g)) {
      const spec = match[1]!;
      if (spec.startsWith(".") || spec.startsWith("host/")) {
        const target = resolve(dirname(file), spec);
        if (target.endsWith(".js") && existsSync(target)) queue.push(target);
      } else {
        const pkg = packageNameOf(spec);
        if (pkg) externals.add(pkg);
      }
    }
  }
  return { files: [...visited], externals };
}

const mainDir = join(root, "dist", "main");
const { files, externals } = traceHeadlessClosure([
  join(mainDir, "headless.js"),
  join(mainDir, "script-worker.js"),
]);

const builtinImportsFile = join(root, "packages", "builtin", "dist", "asterism-runtime-imports.json");
if (!existsSync(builtinImportsFile)) {
  throw new Error("Missing packages/builtin/dist/asterism-runtime-imports.json. Run npm run build first.");
}
for (const spec of JSON.parse(readFileSync(builtinImportsFile, "utf8")) as string[]) {
  const pkg = packageNameOf(spec);
  if (pkg) externals.add(pkg);
}

const rootPkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
  version: string;
  engines?: Record<string, string>;
  dependencies?: Record<string, string>;
};
const builtinPkg = JSON.parse(readFileSync(join(root, "packages", "builtin", "package.json"), "utf8")) as {
  dependencies?: Record<string, string>;
};
const versionLookup = { ...builtinPkg.dependencies, ...rootPkg.dependencies };

const dependencies: Record<string, string> = {};
for (const name of [...externals].sort()) {
  const version = versionLookup[name];
  if (!version) throw new Error(`Could not resolve version for headless runtime dependency: ${name}`);
  dependencies[name] = version;
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

for (const file of files) {
  const rel = relative(root, file);
  const dest = join(outDir, rel);
  mkdirSync(dirname(dest), { recursive: true });
  cpSync(file, dest);
}

const headlessEntry = join(outDir, "dist", "main", "headless.js");
const entrySource = readFileSync(headlessEntry, "utf8");
if (!entrySource.startsWith("#!")) {
  writeFileSync(headlessEntry, `#!/usr/bin/env node\n${entrySource}`);
}
chmodSync(headlessEntry, 0o755);

const builtinSource = join(root, "packages", "builtin");
const builtinDest = join(outDir, "packages", "builtin");
for (const item of ["package.json", "dist", "skills", "docs", join("src", "locales")]) {
  const from = join(builtinSource, item);
  if (!existsSync(from)) continue;
  const to = join(builtinDest, item);
  mkdirSync(dirname(to), { recursive: true });
  cpSync(from, to, { recursive: true });
}

writeFileSync(join(outDir, "package.json"), `${JSON.stringify({
  name: "@asterism-app/headless",
  version: rootPkg.version,
  license: "MIT",
  description: "Standalone pure-Node headless runtime and CLI for Asterism",
  type: "module",
  engines: rootPkg.engines,
  files: ["dist", "packages/builtin"],
  bin: { asterism: "./dist/main/headless.js" },
  dependencies,
}, null, 2)}\n`);

console.log(`Packaged portable headless runtime at ${outDir} (${files.length} chunks, ${Object.keys(dependencies).length} runtime dependencies).`);
