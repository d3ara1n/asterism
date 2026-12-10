import { stat } from "node:fs/promises";
import { dirname, relative, sep } from "node:path";
import { MAX_TEXT_BYTES, validateTextSize } from "./text-io.ts";
import { git, GitExit, insideWorkTree } from "./git.ts";

/** Capture HEAD or staged index once for this read; missing HEAD or an untracked file has an empty baseline. */
export async function readGitBase(
  path: string,
  signal: AbortSignal,
  scope: "head" | "index" = "head",
  fallbackRoot?: string,
): Promise<string | null> {
  const parent = dirname(path);
  const parentExists = await stat(parent).then(info => info.isDirectory(), () => false);
  const directory = parentExists ? parent : fallbackRoot;
  if (!directory || !await insideWorkTree(directory, signal)) return null;
  // Exit status 1 reports absence for check-ignore and `rev-parse --verify --quiet`.
  const read = (cwd: string, args: string[], allowAbsent = false) => git(cwd, args, signal, MAX_TEXT_BYTES).catch(error => {
    signal.throwIfAborted();
    if (allowAbsent && error instanceof GitExit && error.exitCode === 1) return "";
    throw error;
  });
  const root = (await read(directory, ["rev-parse", "--show-toplevel"])).replace(/\r?\n$/, "");
  const file = relative(root, path).split(sep).join("/");
  if (await read(root, ["check-ignore", "--", file], true)) return null;
  if (scope === "index") {
    const staged = await read(root, ["--literal-pathspecs", "ls-files", "-z", "--", file]);
    if (!staged) return "";
    const text = await read(root, ["show", `:${file}`]);
    validateTextSize(text);
    return text;
  }
  const head = (await read(root, ["rev-parse", "--verify", "--quiet", "HEAD"], true)).trim();
  if (!head || !await read(root, ["--literal-pathspecs", "ls-tree", "-z", head, "--", file])) return "";
  const text = await read(root, ["show", `${head}:${file}`]);
  validateTextSize(text);
  return text;
}
