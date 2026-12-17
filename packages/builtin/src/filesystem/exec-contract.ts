import { z } from "zod";
import { defineImplementation, defineTool } from "@asterism-app/sdk/contracts";
import { builtin } from "@asterism-app/builtin-api/contracts";
import { Directory } from "./contract.ts";
import { execResultSchema, OUTPUT_CHAR_LIMIT, MAX_TIMEOUT_SECONDS } from "@asterism-app/sdk/contracts";

export const Exec = defineTool({
  id: builtin.name("tool.exec"), name: "exec",
  description: "Execute a one-shot shell command starting in the directory resource and wait for its output and exit status.",
  guidelines: [
    "Prefer dedicated resource tools over shell commands for file reading, searching, editing, and file management when available.",
    "Each invocation runs a fresh, ephemeral non-interactive shell starting in the directory resource, with no PTY and closed stdin, and waits until the command exits. Working directory changes and shell variables do not persist across calls, and long-running processes such as dev servers or watchers block the call until cancelled or timed out.",
    "Commands use the shared shell selection. shell_list_profile reports the host platform, configured profiles, availability, and the current shared selection.",
    "Normally omit timeout and let the command finish or be cancelled; specify it only when the task has an explicit time limit. Timeout or cancellation stops the running command without undoing completed side effects.",
    `If output exceeds ${OUTPUT_CHAR_LIMIT} Unicode characters, the result retains its tail and includes a truncation notice with the path to a temporary full output log.`,
  ],
  argsSchema: z.strictObject({
    command: z.string().min(1).describe("Command text interpreted by the configured shell."),
    timeout: z.number().positive().max(MAX_TIMEOUT_SECONDS).optional().describe("Total execution limit in seconds; omitted means no timeout."),
  }).describe("A non-interactive shell command and its optional execution timeout."),
});
export const DirectoryExec = defineImplementation({
  ...builtin.data("directory.exec", execResultSchema.describe("Processed shell output, optional temporary log location and execution status.")),
  resource: Directory, tool: Exec,
  targetSchema: z.null().describe("The directory resource supplies the initial working directory; target is omitted or null."),
  effect: "write", execution: "sequential",
});
