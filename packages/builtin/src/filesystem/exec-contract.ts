import { defineImplementation, defineTool } from "@asterism-app/sdk/contracts";
import { builtin } from "@asterism-app/builtin-api/contracts";
import { Directory } from "./contract.ts";
import { execResultSchema, OUTPUT_CHAR_LIMIT, MAX_TIMEOUT_SECONDS } from "@asterism-app/sdk/contracts";

export const Exec = defineTool({
  id: builtin.name("tool.exec"), name: "exec", kind: "freeform",
  description: "Execute a one-shot shell command starting in the directory resource and wait for its output and exit status.",
  guidelines: [
    "The exec input starts with an optional timeout line, then a required line containing only --. Without a timeout, -- is the first line of the exec input. Each header line ends with LF or CRLF.",
    `The optional line is timeout <seconds>, with a single positive decimal value up to ${MAX_TIMEOUT_SECONDS}. It sets the time limit for this command. Omission means no command timeout.`,
    "The nonempty shell command starts immediately after the line ending of --. All remaining text is passed unchanged to the shell.",
    "Each invocation runs a fresh, ephemeral non-interactive shell starting in the directory resource, with no PTY and closed stdin, and waits until the command exits. Working directory changes and shell variables do not persist across calls, and long-running processes such as dev servers or watchers block the call until cancelled or timed out.",
    "Commands use the shared shell selection. shell_list_profile reports the host platform, configured profiles, availability, and the current shared selection.",
    "For direct interactive desktop calls on macOS and Linux, sudo -A can request authentication from the user through Asterism when the system sudo process can be verified. Windows uses native UAC where supported and enabled.",
    "Timeout or cancellation stops the running command without undoing completed side effects.",
    `If output exceeds ${OUTPUT_CHAR_LIMIT} Unicode characters, the result retains its tail and includes a truncation notice with the path to a temporary full output log.`,
  ],
});
export const DirectoryExec = defineImplementation({
  ...builtin.data("directory.exec", execResultSchema.describe("Processed shell output, optional temporary log location and execution status.")),
  resource: Directory, tool: Exec,
  effect: "write", execution: "sequential",
});
