import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { runtimeImportsFile } from "./bundle-runtime-imports.ts";

const root = resolve(import.meta.dirname, "..");
const outArgIndex = process.argv.indexOf("--out");
const outDir = resolve(outArgIndex >= 0 && process.argv[outArgIndex + 1] ? process.argv[outArgIndex + 1]! : join(root, "dist", "headless"));

function packageNameOf(specifier: string): string | null {
  if (!specifier || specifier.startsWith(".") || specifier.startsWith("/") || specifier.startsWith("node:")) return null;
  if (specifier.startsWith("@")) {
    const parts = specifier.split("/");
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : null;
  }
  return specifier.split("/")[0] ?? null;
}

const headlessDist = join(root, "packages", "headless", "dist");
const headlessImportsFile = join(headlessDist, runtimeImportsFile);
if (!existsSync(headlessImportsFile)) {
  throw new Error(`Missing ${headlessImportsFile}. Run npm run build:headless first.`);
}
const builtinImportsFile = join(root, "packages", "builtin", "dist", runtimeImportsFile);
if (!existsSync(builtinImportsFile)) {
  throw new Error(`Missing ${builtinImportsFile}. Run npm run build:plugins first.`);
}

// Derive runtime dependencies strictly from bundler-emitted module graphs (no regex scanning of JS chunks).
const externals = new Set<string>();
for (const file of [headlessImportsFile, builtinImportsFile]) {
  for (const spec of JSON.parse(readFileSync(file, "utf8")) as string[]) {
    const pkg = packageNameOf(spec);
    if (pkg) externals.add(pkg);
  }
}

const rootPkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
  version: string;
  engines?: Record<string, string>;
};
const runtimePkg = JSON.parse(readFileSync(join(root, "packages", "runtime", "package.json"), "utf8")) as {
  dependencies?: Record<string, string>;
};
const builtinPkg = JSON.parse(readFileSync(join(root, "packages", "builtin", "package.json"), "utf8")) as {
  dependencies?: Record<string, string>;
};
const versionLookup: Record<string, string> = {
  ...builtinPkg.dependencies,
  ...runtimePkg.dependencies,
};

const dependencies: Record<string, string> = {};
for (const name of [...externals].sort()) {
  const version = versionLookup[name];
  if (!version) throw new Error(`Could not resolve version for pure-Node headless dependency "${name}" in packages/runtime or packages/builtin.`);
  dependencies[name] = version;
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

let chunkCount = 0;
function copyDist(fromDir: string, toDir: string) {
  mkdirSync(toDir, { recursive: true });
  for (const entry of readdirSync(fromDir, { withFileTypes: true })) {
    const src = join(fromDir, entry.name);
    const dst = join(toDir, entry.name);
    if (entry.isDirectory()) {
      copyDist(src, dst);
      continue;
    }
    if (entry.name === runtimeImportsFile || entry.name.endsWith(".map")) continue;
    cpSync(src, dst);
    chunkCount++;
  }
}
copyDist(headlessDist, join(outDir, "dist"));

const headlessEntry = join(outDir, "dist", "headless.js");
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
  bin: { asterism: "./dist/headless.js" },
  dependencies,
}, null, 2)}\n`);

console.log(`Packaged portable headless runtime at ${outDir} (${chunkCount} files, ${Object.keys(dependencies).length} pure-Node dependencies).`);
