import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { createConnection, type Socket } from "node:net";
import type { Json } from "@asterism-app/sdk/contracts";
import type { HeadlessStdioStreams } from "@asterism-app/sdk/runtime";
import { applicationVersion } from "../shared/application.ts";
import { isProcessAlive } from "../storage/instance-lock.ts";
import type { RegisteredEntryDescriptor } from "../plugins/entries.ts";
import type { RegisteredHeadlessCommandDescriptor } from "../plugins/headless-commands.ts";
import {
  attachNdjsonReader,
  ipcServerFrameSchema,
  localIpcEndpointPath,
  localIpcEndpointSchema,
  localIpcProtocolVersion,
  reconstructIpcError,
  writeIpcFrame,
  type IpcClientFrame,
  type IpcServerFrame,
  type LocalIpcEndpoint,
} from "./protocol.ts";

/** Unified transport contract shared by in-process headless runtimes and attached local IPC clients. */
export interface HeadlessTransport {
  listEntries(signal?: AbortSignal): Promise<readonly RegisteredEntryDescriptor[]>;
  listCommands(signal?: AbortSignal): Promise<readonly RegisteredHeadlessCommandDescriptor[]>;
  resolveCommand(target: string, signal?: AbortSignal): Promise<RegisteredHeadlessCommandDescriptor>;
  runTask(target: string, input: Json, signal?: AbortSignal): Promise<{ command: string; output: Json }>;
  runStdio(target: string, input: Json, streams: HeadlessStdioStreams, signal?: AbortSignal): Promise<number>;
  close(): Promise<void> | void;
}

export interface LocalIpcClient extends HeadlessTransport {
  readonly endpoint: LocalIpcEndpoint;
  close(): void;
}

export function readLocalIpcEndpoint(dataDir: string): LocalIpcEndpoint | null {
  const path = localIpcEndpointPath(dataDir);
  if (!existsSync(path)) return null;
  try {
    const raw = JSON.parse(readFileSync(path, "utf8"));
    const parsed = localIpcEndpointSchema.safeParse(raw);
    if (!parsed.success) return null;
    if (!isProcessAlive(parsed.data.pid)) {
      try { unlinkSync(path); } catch { /* Ignore cleanup race. */ }
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

/**
 * Attempt to attach to a running Asterism runtime instance for `dataDir`.
 * Returns null if no live instance is listening (so the caller can boot in-process).
 */
export async function connectLocalIpc(
  dataDir: string,
  options: { readonly version?: string; readonly timeoutMs?: number } = {},
): Promise<LocalIpcClient | null> {
  const endpoint = readLocalIpcEndpoint(dataDir);
  if (!endpoint) return null;
  const clientVersion = options.version ?? applicationVersion;
  const timeoutMs = options.timeoutMs ?? 2_000;

  let socket: Socket;
  try {
    socket = await new Promise<Socket>((resolveConnect, rejectConnect) => {
      const conn = createConnection(endpoint.socketPath);
      const timer = setTimeout(() => {
        conn.destroy();
        rejectConnect(new Error("Timed out connecting to local Asterism runtime."));
      }, timeoutMs);
      conn.once("connect", () => {
        clearTimeout(timer);
        resolveConnect(conn);
      });
      conn.once("error", error => {
        clearTimeout(timer);
        rejectConnect(error);
      });
    });
  } catch {
    return null;
  }

  const listeners = new Set<(frame: IpcServerFrame) => void>();
  const closeListeners = new Set<(error?: Error) => void>();
  let closed = false;

  const notifyClose = (error?: Error) => {
    if (closed) return;
    closed = true;
    for (const listener of [...closeListeners]) listener(error);
    closeListeners.clear();
    listeners.clear();
  };

  attachNdjsonReader(
    socket,
    ipcServerFrameSchema,
    frame => { for (const listener of [...listeners]) listener(frame); },
    error => { socket.destroy(error); },
  );
  socket.on("error", error => notifyClose(error));
  socket.on("close", () => notifyClose());

  const waitForFrame = (signal?: AbortSignal): Promise<IpcServerFrame> => new Promise((resolveFrame, rejectFrame) => {
    if (closed) { rejectFrame(new Error("Local IPC connection closed.")); return; }
    const onFrame = (frame: IpcServerFrame) => { cleanup(); resolveFrame(frame); };
    const onClose = (error?: Error) => { cleanup(); rejectFrame(error ?? new Error("Local IPC connection closed.")); };
    const onAbort = () => {
      writeIpcFrame(socket, { type: "cancel" });
      cleanup();
      rejectFrame(signal?.reason instanceof Error ? signal.reason : new Error("Operation cancelled."));
    };
    const cleanup = () => {
      listeners.delete(onFrame);
      closeListeners.delete(onClose);
      signal?.removeEventListener("abort", onAbort);
    };
    listeners.add(onFrame);
    closeListeners.add(onClose);
    if (signal) {
      if (signal.aborted) { onAbort(); return; }
      signal.addEventListener("abort", onAbort, { once: true });
    }
  });

  // Authenticate handshake with explicit timeout so a wedged server never stalls the CLI indefinitely.
  writeIpcFrame(socket, {
    type: "auth",
    token: endpoint.token,
    protocolVersion: localIpcProtocolVersion,
    version: clientVersion,
  });
  let hello: IpcServerFrame;
  try {
    hello = await waitForFrame(AbortSignal.timeout(timeoutMs));
  } catch (error) {
    socket.destroy();
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new Error("Timed out authenticating with local Asterism runtime.");
    }
    throw error;
  }
  if (hello.type === "error") {
    socket.destroy();
    throw reconstructIpcError(hello.code, hello.message);
  }
  if (hello.type !== "ready") {
    socket.destroy();
    throw new Error("Unexpected local IPC handshake response.");
  }

  const requestResult = async (frame: IpcClientFrame, signal?: AbortSignal): Promise<Json> => {
    writeIpcFrame(socket, frame);
    const reply = await waitForFrame(signal);
    if (reply.type === "error") throw reconstructIpcError(reply.code, reply.message);
    if (reply.type !== "result") throw new Error(`Unexpected local IPC response: ${reply.type}`);
    return reply.data;
  };

  return {
    endpoint,
    async listEntries(signal) {
      return (await requestResult({ type: "list_entries" }, signal)) as unknown as readonly RegisteredEntryDescriptor[];
    },
    async listCommands(signal) {
      return (await requestResult({ type: "list_commands" }, signal)) as unknown as readonly RegisteredHeadlessCommandDescriptor[];
    },
    async resolveCommand(target, signal) {
      return (await requestResult({ type: "resolve_command", target }, signal)) as unknown as RegisteredHeadlessCommandDescriptor;
    },
    async runTask(target, input, signal) {
      return (await requestResult({ type: "run_task", target, input }, signal)) as { command: string; output: Json };
    },
    async runStdio(target, input, streams, signal) {
      return new Promise<number>((resolveExit, rejectExit) => {
        if (closed) { rejectExit(new Error("Local IPC connection closed.")); return; }
        if (signal?.aborted) {
          rejectExit(signal.reason instanceof Error ? signal.reason : new Error("Operation cancelled."));
          return;
        }
        const onStdinData = (chunk: Buffer | string) => {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          writeIpcFrame(socket, { type: "stdin_data", data: buf.toString("base64") });
        };
        const onStdinEnd = () => { writeIpcFrame(socket, { type: "stdin_end" }); };
        const onAbort = () => { writeIpcFrame(socket, { type: "cancel" }); };
        const cleanup = () => {
          listeners.delete(onFrame);
          closeListeners.delete(onClose);
          streams.stdin.off("data", onStdinData);
          streams.stdin.off("end", onStdinEnd);
          streams.stdin.pause();
          signal?.removeEventListener("abort", onAbort);
        };
        const onFrame = (frame: IpcServerFrame) => {
          if (frame.type === "stdout_data") {
            streams.stdout.write(Buffer.from(frame.data, "base64"));
            return;
          }
          if (frame.type === "stderr_data") {
            streams.stderr.write(Buffer.from(frame.data, "base64"));
            return;
          }
          if (frame.type === "exit") {
            cleanup();
            resolveExit(frame.code);
            return;
          }
          if (frame.type === "error") {
            cleanup();
            rejectExit(reconstructIpcError(frame.code, frame.message));
          }
        };
        const onClose = (error?: Error) => {
          cleanup();
          rejectExit(error ?? new Error("Local IPC connection closed unexpectedly."));
        };
        listeners.add(onFrame);
        closeListeners.add(onClose);
        // Send run_stdio before flowing stdin or forwarding abort so the server initializes activeStdin/activeAbort first.
        writeIpcFrame(socket, { type: "run_stdio", target, input });
        streams.stdin.on("data", onStdinData);
        streams.stdin.on("end", onStdinEnd);
        signal?.addEventListener("abort", onAbort, { once: true });
      });
    },
    close() {
      socket.destroy();
    },
  };
}
