import { PluginApiError } from "@asterism-app/sdk/runtime";
import { filesystemFailure } from "./errors.ts";
import { searchScope } from "./search.ts";
import { directoryPathSearchOutput, rankDirectorySearchPaths, referencePathOutput } from "./search-output.ts";
import { referencePathArguments, runSearch } from "./search-process.ts";

export async function searchReferencePaths(scopes: readonly { root: string; prefix: string }[], query: string, signal: AbortSignal) {
  let prefix = "";
  const { result, records } = referencePathOutput(() => prefix, query);
  try {
    for (const scope of scopes) {
      signal.throwIfAborted();
      const { cwd, operand } = await searchScope(scope.root, ".", true);
      prefix = scope.prefix;
      result.stopReason = await runSearch(cwd, referencePathArguments(operand), records, signal);
      if (result.stopReason !== null) break;
    }
    return { paths: result.files, limited: result.stopReason !== null };
  } catch (error) {
    signal.throwIfAborted();
    const { error: failure } = filesystemFailure(error, "Find reference paths");
    throw new PluginApiError("unavailable", failure.message, failure.code);
  }
}

/** Bounded streaming ripgrep path search for the lazy Directory file tree; respects ignore rules and aborts immediately on limit or cancellation. */
export async function searchDirectoryPaths(root: string, query: string, signal: AbortSignal, limit = 200) {
  const trimmed = query.trim();
  if (!trimmed) return { paths: [] as string[], limited: false };
  const candidateLimit = Math.min(Math.max(limit * 5, limit), 1000);
  const { result, records } = directoryPathSearchOutput(trimmed, candidateLimit);
  try {
    signal.throwIfAborted();
    const { cwd, operand } = await searchScope(root, ".", true);
    result.stopReason = await runSearch(cwd, referencePathArguments(operand, { hidden: true }), records, signal);
    const ranked = rankDirectorySearchPaths(result.files, trimmed);
    return { paths: ranked.slice(0, limit), limited: result.stopReason !== null || ranked.length > limit };
  } catch (error) {
    signal.throwIfAborted();
    const { error: failure } = filesystemFailure(error, "Search directory files");
    throw new PluginApiError("unavailable", failure.message, failure.code);
  }
}
