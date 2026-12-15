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
 * Resolve an application-root directory (such as `packages` or manuals) across:
 * - source workspace runs (`packages/runtime/src/plugins/package-modules.ts`, 4 levels deep),
 * - Electron desktop bundles (`dist/main/*.js`, 2 levels deep),
 * - portable headless bundles (`dist/headless.js`, 1 level deep, or `packages/headless/dist/headless.js`, 3 levels deep).
 */
export function applicationDirectory(path: string): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(here, ".."),
    resolve(here, "../.."),
    resolve(here, "../../.."),
    resolve(here, "../../../.."),
  ];
  for (const root of candidates) {
    const target = join(root, path);
    if (existsSync(target)) return target;
  }
  return join(resolve(here, "../.."), path);
}
