import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { PassThrough } from "node:stream";
import { resolve } from "node:path";
import type { Json } from "@asterism-app/sdk/contracts";
import { PluginApiError } from "@asterism-app/sdk/runtime";
import { applicationVersion } from "../shared/application.ts";
import type { ApplicationService } from "../runtime/service.ts";
import {
  ipcClientFrameSchema,
  localIpcEndpointPath,
  localIpcProtocolVersion,
  localIpcSocketPath,
  type IpcClientFrame,
  type IpcServerFrame,
  type LocalIpcEndpoint,
} from "./protocol.ts";

export interface LocalIpcServer {
  readonly endpoint: LocalIpcEndpoint;
  close(): Promise<void>;
}

function sendFrame(socket: Socket, frame: IpcServerFrame): void {
  if (socket.destroyed || !socket.writable) return;
  socket.write(`${JSON.stringify(frame)}\n`);
}

function writeEndpointAtomic(path: string, endpoint: LocalIpcEndpoint): void {
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(endpoint, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  renameSync(tmp, path);
}

/**
 * Expose a localhost-only Unix socket / Windows named pipe control endpoint for a live ApplicationService.
 * Enables CLI tools and stdio protocol adapters (such as ACP) to attach seamlessly to an already running
 * desktop Asterism instance without contending on the exclusive data-directory lock.
 */
export async function startLocalIpcServer(
  dataDir: string,
  service: ApplicationService,
  options: { readonly version?: string; readonly pid?: number } = {},
): Promise<LocalIpcServer> {
  const root = resolve(dataDir);
  mkdirSync(root, { recursive: true });
  const socketPath = localIpcSocketPath(root);
  const endpointPath = localIpcEndpointPath(root);
  const token = randomBytes(24).toString("hex");
  const version = options.version ?? applicationVersion;
  const endpoint: LocalIpcEndpoint = {
    protocolVersion: localIpcProtocolVersion,
    version,
    pid: options.pid ?? process.pid,
    socketPath,
    token,
    startedAt: new Date().toISOString(),
  };

  if (process.platform !== "win32" && existsSync(socketPath)) {
    try { unlinkSync(socketPath); } catch { /* Ignore stale socket cleanup race. */ }
  }

  const sockets = new Set<Socket>();
  const server: Server = createServer(socket => {
    sockets.add(socket);
    let authenticated = false;
    let activeAbort: AbortController | null = null;
    let activeStdin: PassThrough | null = null;
    let buffer = "";

    const cleanupConnection = () => {
      sockets.delete(socket);
      activeAbort?.abort(new Error("Local IPC client disconnected."));
      activeAbort = null;
      if (activeStdin && !activeStdin.writableEnded) activeStdin.end();
      activeStdin = null;
    };

    const fail = (code: string, message: string) => {
      sendFrame(socket, { type: "error", code, message });
      socket.end();
    };

    const handleFrame = (frame: IpcClientFrame) => {
      if (!authenticated) {
        if (frame.type !== "auth") {
          fail("unauthorized", "Authentication required.");
          return;
        }
        if (frame.protocolVersion !== localIpcProtocolVersion) {
          fail("protocol_mismatch", `Local IPC protocol mismatch (client=${frame.protocolVersion}, host=${localIpcProtocolVersion}).`);
          return;
        }
        if (frame.token !== token) {
          fail("unauthorized", "Invalid local IPC token.");
          return;
        }
        authenticated = true;
        sendFrame(socket, { type: "ready", version });
        return;
      }

      if (frame.type === "cancel") {
        activeAbort?.abort(new Error("Cancelled by local IPC client."));
        return;
      }
      if (frame.type === "stdin_data") {
        if (activeStdin && !activeStdin.writableEnded) {
          activeStdin.write(Buffer.from(frame.data, "base64"));
        }
        return;
      }
      if (frame.type === "stdin_end") {
        if (activeStdin && !activeStdin.writableEnded) activeStdin.end();
        return;
      }

      if (activeAbort) {
        fail("conflict", "A command is already running on this connection.");
        return;
      }

      if (frame.type === "list_entries") {
        sendFrame(socket, { type: "result", data: service.sessions.entries.list() as unknown as Json });
        return;
      }
      if (frame.type === "list_commands") {
        sendFrame(socket, { type: "result", data: service.sessions.headlessCommands.list() as unknown as Json });
        return;
      }

      const controller = new AbortController();
      activeAbort = controller;
      const done = () => {
        if (activeAbort === controller) activeAbort = null;
      };

      const reportError = (error: unknown) => {
        const code = error instanceof PluginApiError ? error.code : "failed";
        const message = error instanceof Error ? error.message : String(error);
        sendFrame(socket, { type: "error", code, message });
      };

      if (frame.type === "start_entry") {
        void (async () => {
          try {
            const entry = service.sessions.entries.resolve(frame.target);
            const output = await service.sessions.entries.invoke(entry.id, frame.input, { signal: controller.signal }, null);
            sendFrame(socket, { type: "result", data: { entry: entry.id, output } });
          } catch (error) {
            reportError(error);
          } finally {
            done();
          }
        })();
        return;
      }

      if (frame.type === "run_task") {
        void (async () => {
          try {
            const cmd = service.sessions.headlessCommands.resolve(frame.target);
            const output = await service.sessions.headlessCommands.invokeTask(cmd.id, frame.input, { signal: controller.signal });
            sendFrame(socket, { type: "result", data: { command: cmd.id, output } });
          } catch (error) {
            reportError(error);
          } finally {
            done();
          }
        })();
        return;
      }

      if (frame.type === "run_stdio") {
        const stdin = new PassThrough();
        const stdout = new PassThrough();
        const stderr = new PassThrough();
        activeStdin = stdin;
        stdout.on("data", chunk => {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          sendFrame(socket, { type: "stdout_data", data: buf.toString("base64") });
        });
        stderr.on("data", chunk => {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          sendFrame(socket, { type: "stderr_data", data: buf.toString("base64") });
        });
        void (async () => {
          try {
            const cmd = service.sessions.headlessCommands.resolve(frame.target);
            const code = await service.sessions.headlessCommands.invokeStdio(
              cmd.id,
              frame.input,
              { stdin, stdout, stderr },
              { signal: controller.signal },
            );
            stdout.end();
            stderr.end();
            sendFrame(socket, { type: "exit", code });
          } catch (error) {
            stdout.end();
            stderr.end();
            reportError(error);
          } finally {
            if (activeStdin === stdin) activeStdin = null;
            if (!stdin.writableEnded) stdin.end();
            done();
          }
        })();
      }
    };

    socket.on("data", chunk => {
      buffer += chunk.toString("utf8");
      let newline = buffer.indexOf("\n");
      while (newline >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (line) {
          try {
            const parsed = ipcClientFrameSchema.parse(JSON.parse(line));
            handleFrame(parsed);
          } catch (error) {
            fail("invalid_request", error instanceof Error ? error.message : "Invalid IPC frame.");
            return;
          }
        }
        newline = buffer.indexOf("\n");
      }
    });
    socket.on("close", cleanupConnection);
    socket.on("error", cleanupConnection);
  });

  await new Promise<void>((resolveListen, rejectListen) => {
    const onError = (error: Error) => { rejectListen(error); };
    server.once("error", onError);
    server.listen(socketPath, () => {
      server.off("error", onError);
      if (process.platform !== "win32") {
        try { chmodSync(socketPath, 0o600); } catch { /* Best effort permission tightening. */ }
      }
      resolveListen();
    });
  });

  try {
    writeEndpointAtomic(endpointPath, endpoint);
  } catch (error) {
    server.close();
    if (process.platform !== "win32" && existsSync(socketPath)) {
      try { unlinkSync(socketPath); } catch { /* Ignore cleanup failure. */ }
    }
    throw error;
  }

  let closed = false;
  return {
    endpoint,
    async close() {
      if (closed) return;
      closed = true;
      for (const socket of sockets) socket.destroy();
      sockets.clear();
      await new Promise<void>(resolveClose => server.close(() => resolveClose()));
      try { unlinkSync(endpointPath); } catch { /* Already removed. */ }
      if (process.platform !== "win32") {
        try { unlinkSync(socketPath); } catch { /* Already removed. */ }
      }
    },
  };
}
