import { realpath, stat } from "node:fs/promises";
import { join } from "node:path";
import { pathWithin } from "@asterism-app/runtime/storage/paths.ts";

/** Both the requested path and an implicit index must resolve inside the real mount root. */
export async function resolvePreviewFile(root: string, requested: string) {
  let path = await realpath(requested);
  if (pathWithin(root, path) === null) return null;
  let info = await stat(path);
  const directory = info.isDirectory();
  if (directory) {
    path = await realpath(join(path, "index.html"));
    if (pathWithin(root, path) === null) return null;
    info = await stat(path);
  }
  return info.isFile() ? { path, size: info.size, directory } : null;
}
