import { execFileSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { artifactDirectory, artifactFile, artifactSchema } from "@asterism-app/plugin-build/artifact";
import { applicationManualLayout, publicPackageFolder } from "@asterism-app/runtime/plugins/distribution-layout.ts";
import { runtimeImportsFile } from "./bundle-runtime-imports.ts";
import { dependencyManifest, packageName, readJson, type DistributionManifest } from "./release-dependencies.ts";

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

const builtinDir = join(root, "packages", "builtin");
const builtinImportsFile = join(builtinDir, artifactDirectory, runtimeImportsFile);
if (!existsSync(builtinImportsFile)) {
  throw new Error(`Missing ${builtinImportsFile}. Run npm run build:plugins first.`);
}

// Build into an isolated staging directory so packaging never overwrites packages/headless/dist with packaged flags.
const stageDir = join(outDir, ".bundle");
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

try {
  execFileSync(
    process.execPath,
    [join(root, "node_modules", "vite", "bin", "vite.js"), "build", "--config", "vite.config.ts"],
    {
      cwd: join(root, "packages", "headless"),
      stdio: "inherit",
      env: { ...process.env, ASTERISM_BUILD_PACKAGED: "1", ASTERISM_HEADLESS_OUT_DIR: stageDir },
    },
  );

  const headlessImportsFile = join(stageDir, runtimeImportsFile);
  if (!existsSync(headlessImportsFile)) {
    throw new Error(`Missing ${headlessImportsFile} after headless build.`);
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
  const builtinPkg = JSON.parse(readFileSync(join(builtinDir, "package.json"), "utf8")) as {
    name: string;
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
  copyDist(stageDir, join(outDir, "dist"));

  const headlessEntry = join(outDir, "dist", "headless.js");
  chmodSync(headlessEntry, 0o755);

  const builtinDest = join(outDir, "packages", "builtin");
  for (const item of ["package.json", "dist", "skills", "docs", join("src", "locales")]) {
    const from = join(builtinDir, item);
    if (!existsSync(from)) continue;
    const to = join(builtinDest, item);
    mkdirSync(dirname(to), { recursive: true });
    cpSync(from, to, { recursive: true });
  }

  // Ship manifests and manuals for public packages provided by builtin (e.g. @asterism-app/builtin-api)
  // as sibling directories under packages/ (outside node_modules so npm pack, npm install --omit=dev, and
  // container tarballs never prune them).
  const builtinArtifact = artifactSchema.parse(readJson(join(builtinDir, artifactDirectory, artifactFile)));
  const builtinPublicPackages = [...new Set(Object.keys(builtinArtifact.public.runtime).map(packageName))]
    .filter(name => name !== builtinPkg.name);
  for (const pkgName of builtinPublicPackages) {
    const manifestPath = dependencyManifest("packages/builtin", pkgName);
    if (!manifestPath) throw new Error(`Missing public package manifest for ${pkgName}.`);
    const pkgRoot = realpathSync(dirname(manifestPath));
    const pkgManifest = readJson<DistributionManifest>(manifestPath);
    const destRoot = join(outDir, "packages", publicPackageFolder(pkgName));
    mkdirSync(destRoot, { recursive: true });
    cpSync(manifestPath, join(destRoot, "package.json"));
    for (const manualDir of pkgManifest.asterism?.manual ?? []) {
      const srcManual = join(pkgRoot, manualDir);
      if (!existsSync(srcManual)) continue;
      cpSync(srcManual, join(destRoot, manualDir), {
        recursive: true,
        filter: item => {
          const rel = relative(srcManual, item);
          return !rel.split(/[\\/]/u).includes("node_modules") && !rel.endsWith(".test.ts") && !rel.endsWith(".test.tsx");
        },
      });
    }
  }

  // Ship application manuals referenced by applicationManuals (under their source-relative paths, safe from root npm install).
  for (const { from } of applicationManualLayout) {
    const src = join(root, from);
    if (!existsSync(src)) continue;
    const dst = join(outDir, from);
    mkdirSync(dirname(dst), { recursive: true });
    cpSync(src, dst, {
      recursive: true,
      filter: item => {
        const rel = relative(src, item);
        return !rel.split(/[\\/]/u).includes("node_modules") && !rel.endsWith(".test.ts") && !rel.endsWith(".test.tsx");
      },
    });
  }

  writeFileSync(join(outDir, "package.json"), `${JSON.stringify({
    name: "@asterism-app/headless",
    version: rootPkg.version,
    license: "MIT",
    description: "Standalone pure-Node headless runtime and CLI for Asterism",
    type: "module",
    engines: rootPkg.engines,
    files: ["dist", "docs", "packages"],
    bin: { asterism: "./dist/headless.js" },
    dependencies,
  }, null, 2)}\n`);

  console.log(`Packaged portable headless runtime at ${outDir} (${chunkCount} files, ${Object.keys(dependencies).length} pure-Node dependencies, ${builtinPublicPackages.length} bundled public package metadata).`);
} finally {
  rmSync(stageDir, { recursive: true, force: true });
}
