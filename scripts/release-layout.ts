import { join, relative, resolve } from "node:path";
import { artifactDirectory, artifactFile, artifactSchema } from "@asterism-app/plugin-build/artifact";
import { applicationManualLayout } from "@asterism-app/runtime/plugins/distribution-layout.ts";
import { detectLinuxLibc, npmBinaryCandidates } from "@asterism-app/runtime/plugins/npm-launcher.ts";
import { runtimeImportsFile } from "./bundle-runtime-imports.ts";
import { dependencyExclusions, dependencyManifest, packageName, readJson, runtimeDependencyNames, type DistributionManifest } from "./release-dependencies.ts";

export const builtinDirectory = "packages/builtin";

function nativeBindings() {
  const target = `${process.platform}-${process.arch}`;
  const linux = process.platform === "linux";
  const watcher = linux ? `${target}-${detectLinuxLibc(process.platform) ?? "glibc"}` : target;
  // node-pty 1.1 ships macOS and Windows prebuilds together and compiles on Linux during npm install.
  // Its loader prefers build/ over prebuilds/, so stale local builds must not shadow the selected binding.
  const pty = linux ? "build/Release" : `prebuilds/${target}`;
  const ptyFiles = process.platform === "win32" ? ["pty.node", "conpty.node", "conpty_console_list.node"]
    : process.platform === "darwin" ? ["pty.node", "spawn-helper"] : ["pty.node"];
  return {
    exclusions: [
      "!**/node_modules/@parcel/watcher/build{,/**}",
      "!**/node_modules/node-pty/third_party{,/**}",
      "!**/node_modules/node-pty/deps/winpty/!(LICENSE){,/**}",
      linux ? "!**/node_modules/node-pty/build/!(Release){,/**}" : "!**/node_modules/node-pty/build{,/**}",
      linux ? "!**/node_modules/node-pty/prebuilds{,/**}" : `!**/node_modules/node-pty/prebuilds/!(${target}){,/**}`,
    ],
    physicalInputs: [
      `node_modules/@parcel/watcher-${watcher}/watcher.node`,
      ...ptyFiles.map(file => `node_modules/node-pty/${pty}/${file}`),
    ],
  };
}

export function releaseLayout() {
  const artifact = artifactSchema.parse(readJson(join(builtinDirectory, artifactDirectory, artifactFile)));
  const builtin = readJson<DistributionManifest>(join(builtinDirectory, "package.json"));
  const binary = npmBinaryCandidates().find(candidate => dependencyManifest("", candidate.package));
  if (!binary) throw new Error(`Missing bundled pnpm binary package for ${process.platform}-${process.arch}.`);
  const publicPackages = [...new Set([...Object.keys(artifact.public.runtime), ...Object.keys(artifact.public.renderer)].map(packageName))]
    .filter(name => name !== builtin.name);
  const manuals = (builtin.asterism?.manual ?? []).map(path => `${builtinDirectory}/${path}`);
  const publicManuals = publicPackages.flatMap(name => {
    const manifest = dependencyManifest(builtinDirectory, name);
    if (!manifest) throw new Error(`Missing documentation package ${name}.`);
    const directories = readJson<DistributionManifest>(manifest).asterism?.manual ?? [];
    return directories.map(path => ({ from: relative(resolve("."), join(manifest, "..", path)).replaceAll("\\", "/"), to: `node_modules/${name}/${path}` }));
  });
  const imports = (directory: string) => readJson<string[]>(join(directory, runtimeImportsFile));
  const roots = [
    { directory: "", imports: [...imports("dist/main"), ...imports("packages/headless/dist"), binary.package, ...applicationManualLayout
      .flatMap(({ to }) => to.startsWith("node_modules/") ? [packageName(to.slice("node_modules/".length))] : [])] },
    { directory: builtinDirectory, imports: [...imports(join(builtinDirectory, artifactDirectory)), ...publicPackages] },
  ];
  const used = runtimeDependencyNames(roots);
  const native = nativeBindings();
  // The decoder runs in Node mode. Resolve its ESM entry, PDF assets and native canvas from physical files.
  const decoder = "dist/main/raster-worker.js";
  const rasterPackages = [...used].filter(name => name.startsWith("@napi-rs/canvas") || name === "pdfjs-dist" || name === "image-size");
  const manualFiles = [...applicationManualLayout.map(({ from, to }) => ({ from, to })), ...publicManuals];
  return {
    exclusions: [...dependencyExclusions("package-lock.json", used), ...native.exclusions],
    // electron-builder can match a FileSet by its source path rather than by its final archive path.
    unpack: [decoder, ...new Set([...manuals, ...manualFiles.flatMap(({ from, to }) => [from, to]), `node_modules/${binary.package}`,
      ...rasterPackages.map(name => `node_modules/${name}`)].map(path => `${path}/**`))],
    physicalInputs: [
      ...native.physicalInputs,
      decoder, "node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs", "node_modules/image-size/package.json",
      "node_modules/@napi-rs/canvas/index.js",
      ...manuals,
      ...manualFiles.map(file => file.to),
      `node_modules/${binary.package}/${binary.entry}`,
    ],
    manualFiles,
    roots,
  };
}
