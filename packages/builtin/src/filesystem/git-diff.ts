import { isUtf8 } from "node:buffer";
import { lstat, readFile, readlink } from "node:fs/promises";
import { relative, resolve, sep } from "node:path";
import { formatPatch, structuredPatch } from "diff";
import type { z } from "zod";
import type { ReadDirectoryDiff } from "./editor-contract.ts";
import { FilesystemError, failed } from "./errors.ts";
import { git, GitExit, insideWorkTree } from "./git.ts";
import { directoryEntryTarget } from "./paths.ts";
import { MAX_TEXT_BYTES, validateTextSize } from "./text-io.ts";
import { TextError } from "../shared/text.ts";
import type { DirectoryDiffScope } from "./diff-hunks.ts";
export { splitPatchHunks, type DirectoryDiffScope, type SplitPatchHunk } from "./diff-hunks.ts";

type DiffResult = z.infer<typeof ReadDirectoryDiff.output>;

/** Git does not include untracked additions in diff, so construct just that case from current bytes. */
export function untrackedDiff(path: string, bytes: Buffer, mode: string): DiffResult {
  if (!isUtf8(bytes)) return { kind: "binary" };
  const text = bytes.toString("utf8");
  try { validateTextSize(text); }
  catch (error) {
    if (error instanceof TextError && error.code === "unsupported_text") return { kind: "binary" };
    throw error;
  }
  const patch = structuredPatch("/dev/null", `b/${path}`, "", text);
  patch.isGit = true; patch.isCreate = true; patch.newMode = mode;
  return { kind: "patch", patch: formatPatch(patch) };
}

export function gitDiffResult(patch: string): DiffResult {
  if (!patch) return { kind: "empty" };
  return /^Binary files .* differ$/mu.test(patch) ? { kind: "binary" } : { kind: "patch", patch };
}

const DIFF_CONFIG_ARGS = ["-c", "diff.noprefix=false", "-c", "diff.mnemonicPrefix=false", "-c", "diff.relative=false"] as const;

/** Git changes for a file: net against HEAD ("all"), index vs HEAD ("staged"), or worktree vs index ("unstaged"). */
export async function readDirectoryDiff(root: string, path: string, signal: AbortSignal, scope: DirectoryDiffScope = "all"): Promise<DiffResult> {
  signal.throwIfAborted();
  const selected = await directoryEntryTarget(root, path);
  if (!await insideWorkTree(selected.root, signal)) return { kind: "empty" };
  // Keep the lexical Git path after validating its resolution inside the resource.
  const target = resolve(selected.root, path);
  const file = relative(selected.root, target).split(sep).join("/");
  if (!file) throw new FilesystemError(failed("not_file", "The diff target requires a file; directories are not expanded."));

  if (scope === "staged") {
    return gitDiffResult(await git(selected.root, [...DIFF_CONFIG_ARGS, "--literal-pathspecs", "diff", "--cached", "--no-ext-diff", "--no-textconv", "--no-color", "--", file], signal));
  }

  const status = await git(selected.root, ["--literal-pathspecs", "status", "--porcelain=v1", "-z", "--untracked-files=all", "--", file], signal);
  if (status.startsWith("?? ")) {
    const info = await lstat(selected.path);
    if (info.isSymbolicLink()) return untrackedDiff(file, await readlink(selected.path, { encoding: "buffer" }), "120000");
    if (!info.isFile()) throw new FilesystemError(failed("not_file", "The diff target requires a file; directories are not expanded."));
    if (info.size > MAX_TEXT_BYTES) throw new TextError("file_too_large", "The target exceeds the 8 MiB text file limit.");
    return untrackedDiff(file, await readFile(selected.path, { signal }), info.mode & 0o111 ? "100755" : "100644");
  }

  if (scope === "unstaged") {
    return gitDiffResult(await git(selected.root, [...DIFF_CONFIG_ARGS, "--literal-pathspecs", "diff", "--no-ext-diff", "--no-textconv", "--no-color", "--", file], signal));
  }

  const head = await git(selected.root, ["rev-parse", "--verify", "--quiet", "HEAD"], signal).then(out => out.trim(), error => {
    signal.throwIfAborted();
    if (error instanceof GitExit && error.exitCode === 1) return "";
    throw error;
  });
  const base = head || (await git(selected.root, ["hash-object", "-t", "tree", "--stdin"], signal)).trim();
  // Git owns attributes, EOL normalization and file-mode semantics. External renderers cannot supply a patch contract.
  return gitDiffResult(await git(selected.root, [...DIFF_CONFIG_ARGS, "--literal-pathspecs", "diff", "--no-ext-diff", "--no-textconv", "--no-color", base, "--", file], signal));
}
