import { createHash } from "node:crypto";
import type { Socket } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { z } from "zod";
import { jsonSchema } from "@asterism-app/sdk/contracts";
import { PluginApiError } from "@asterism-app/sdk/runtime";

export const localIpcProtocolVersion = 1;
export const localIpcEndpointFile = ".runtime-endpoint.json";

export const localIpcEndpointSchema = z.strictObject({
  protocolVersion: z.literal(localIpcProtocolVersion),
  version: z.string().min(1),
  pid: z.number().int().positive(),
  socketPath: z.string().min(1),
  token: z.string().min(16),
  startedAt: z.string().min(1),
});
export type LocalIpcEndpoint = z.infer<typeof localIpcEndpointSchema>;

export const ipcClientFrameSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("helper"),
    route: z.strictObject({
      signature: z.string(), contract: z.string(), context: z.string(),
      object: z.strictObject({ sessionId: z.string(), id: z.string(), kind: z.string() }),
    }),
    args: z.array(z.string()),
  }),
  z.strictObject({ type: z.literal("auth"), token: z.string().min(1), protocolVersion: z.number().int(), version: z.string().min(1) }),
  z.strictObject({ type: z.literal("list_entries") }),
  z.strictObject({ type: z.literal("list_commands") }),
  z.strictObject({ type: z.literal("resolve_command"), target: z.string().min(1) }),
  z.strictObject({ type: z.literal("run_task"), target: z.string().min(1), input: jsonSchema }),
  z.strictObject({ type: z.literal("run_stdio"), target: z.string().min(1), input: jsonSchema }),
  z.strictObject({ type: z.literal("stdin_data"), data: z.string() }),
  z.strictObject({ type: z.literal("stdin_end") }),
  z.strictObject({ type: z.literal("cancel") }),
]);
export type IpcClientFrame = z.infer<typeof ipcClientFrameSchema>;

export const ipcServerFrameSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("ready"), version: z.string().min(1) }),
  z.strictObject({ type: z.literal("result"), data: jsonSchema }),
  z.strictObject({ type: z.literal("stdout_data"), data: z.string() }),
  z.strictObject({ type: z.literal("stderr_data"), data: z.string() }),
  z.strictObject({ type: z.literal("exit"), code: z.number().int() }),
  z.strictObject({ type: z.literal("error"), code: z.string().min(1), message: z.string() }),
]);
export type IpcServerFrame = z.infer<typeof ipcServerFrameSchema>;

const pluginApiErrorCodes = new Set<PluginApiError["code"]>([
  "invalid_argument",
  "foreign_resource",
  "foreign_event",
  "unavailable",
  "rejected",
  "conflict",
  "not_found",
]);

/** Reconstruct structured PluginApiError instances across the local IPC boundary when the error code matches. */
export function reconstructIpcError(code: string, message: string): Error {
  if (pluginApiErrorCodes.has(code as PluginApiError["code"])) {
    return new PluginApiError(code as PluginApiError["code"], message);
  }
  return new Error(message);
}

/** Write one newline-delimited JSON frame to an open local IPC socket. */
export function writeIpcFrame(socket: Socket, frame: IpcClientFrame | IpcServerFrame): void {
  if (socket.destroyed || !socket.writable) return;
  socket.write(`${JSON.stringify(frame)}\n`);
}

/**
 * Attach a UTF-8 safe NDJSON frame decoder to a socket.
 * Uses socket.setEncoding("utf8") so multi-byte characters split across socket chunks are preserved intact.
 */
export function attachNdjsonReader<T>(
  socket: Socket,
  schema: z.ZodType<T>,
  onFrame: (frame: T) => void,
  onInvalid: (error: Error) => void,
): void {
  let buffer = "";
  socket.setEncoding("utf8");
  socket.on("data", (chunk: string) => {
    buffer += chunk;
    let newline = buffer.indexOf("\n");
    while (newline >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line) {
        let frame: T;
        try {
          frame = schema.parse(JSON.parse(line));
        } catch (error) {
          onInvalid(error instanceof Error ? error : new Error(String(error)));
          return;
        }
        onFrame(frame);
      }
      newline = buffer.indexOf("\n");
    }
  });
}

/** Deterministic, length-safe local socket/pipe path keyed by canonical dataDir. */
export function localIpcSocketPath(dataDir: string, platform: NodeJS.Platform = process.platform): string {
  const hash = createHash("sha256").update(resolve(dataDir)).digest("hex").slice(0, 20);
  if (platform === "win32") return `\\\\.\\pipe\\asterism-ipc-${hash}`;
  return join(tmpdir(), `asterism-ipc-${hash}.sock`);
}

export function localIpcEndpointPath(dataDir: string): string {
  return join(resolve(dataDir), localIpcEndpointFile);
}
