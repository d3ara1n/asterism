import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Rewrite archive segments to the physical unpacked tree for an OS consumer. */
export function unpackedArchivePath(entry: string): string | null {
  const segments = entry.split(/[\\/]/u);
  let archive = -1;
  for (let index = 0; index < segments.length; index += 1) if (segments[index]!.endsWith(".asar")) archive = index;
  if (archive < 0) return null;
  const separator = entry.match(/[\\/]/u)?.[0] ?? "/";
  return [...segments.slice(0, archive), `${segments[archive]}.unpacked`, ...segments.slice(archive + 1)].join(separator);
}

/**
 * Resolve the single canonical application root containing bundled packages (`packages/builtin/package.json`) across:
 * - portable headless bundles (`dist/headless.js`, 1 level deep),
 * - Electron desktop bundles (`dist/main/*.js`, 2 levels deep),
 * - Electron packaged headless bundles (`app.asar/packages/headless/dist/headless.js`, 3 levels deep),
 * - source workspace runs (`packages/runtime/src/plugins/package-modules.ts`, 4 levels deep).
 */
export function applicationRoot(fromDirectory: string = dirname(fileURLToPath(import.meta.url))): string {
  const candidates = [
    resolve(fromDirectory, ".."),
    resolve(fromDirectory, "../.."),
    resolve(fromDirectory, "../../.."),
    resolve(fromDirectory, "../../../.."),
  ];
  for (const root of candidates) {
    if (existsSync(join(root, "packages", "builtin", "package.json"))) return root;
  }
  return resolve(fromDirectory, "../..");
}

let cachedApplicationRoot: string | undefined;

/** Resolve a path relative to the single canonical application root without probing unrelated parent directories. */
export function applicationDirectory(path: string): string {
  cachedApplicationRoot ??= applicationRoot();
  return join(cachedApplicationRoot, path);
}
