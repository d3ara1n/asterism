import { readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve, sep } from "node:path";
import { directoryQuery, type DirectoryResult } from "../shared/directory-browser.ts";

/** Navigation returns host-native addresses, including each parent and child. */
export async function listHostDirectories(raw: unknown): Promise<DirectoryResult> {
  const query = directoryQuery.safeParse(raw);
  if (!query.success) return { ok: false, error: { code: "invalid_request", message: "Invalid directory query." } };
  const input = query.data.path || "~";
  const path = input === "~" ? homedir() : input.startsWith("~/") || input.startsWith(`~${sep}`) ? join(homedir(), input.slice(2)) : input;
  if (!isAbsolute(path)) return { ok: false, error: { code: "invalid_path", message: "Enter an absolute directory path." } };
  try {
    const current = resolve(path), parent = dirname(current);
    const children = [];
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const child = join(current, entry.name);
      if (entry.isDirectory() || (entry.isSymbolicLink() && await stat(child).then(info => info.isDirectory(), () => false)))
        children.push({ name: entry.name, path: child });
    }
    children.sort((a, b) => a.name.localeCompare(b.name));
    return { ok: true, listing: { path: current, parent: parent === current ? null : parent, children } };
  } catch (error) {
    return { ok: false, error: { code: "unavailable", message: error instanceof Error ? error.message : String(error) } };
  }
}
