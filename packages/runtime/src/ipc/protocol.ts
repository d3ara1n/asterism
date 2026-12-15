import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { z } from "zod";
import { jsonSchema } from "@asterism-app/sdk/contracts";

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
  z.strictObject({ type: z.literal("auth"), token: z.string().min(1), protocolVersion: z.number().int(), version: z.string().min(1) }),
  z.strictObject({ type: z.literal("list_entries") }),
  z.strictObject({ type: z.literal("list_commands") }),
  z.strictObject({ type: z.literal("start_entry"), target: z.string().min(1), input: jsonSchema }),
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

/** Deterministic, length-safe local socket/pipe path keyed by canonical dataDir. */
export function localIpcSocketPath(dataDir: string, platform: NodeJS.Platform = process.platform): string {
  const hash = createHash("sha256").update(resolve(dataDir)).digest("hex").slice(0, 20);
  if (platform === "win32") return `\\\\.\\pipe\\asterism-ipc-${hash}`;
  return join(tmpdir(), `asterism-ipc-${hash}.sock`);
}

export function localIpcEndpointPath(dataDir: string): string {
  return join(resolve(dataDir), localIpcEndpointFile);
}
