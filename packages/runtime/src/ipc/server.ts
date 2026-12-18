import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { PassThrough } from "node:stream";
import { resolve } from "node:path";
import type { Json } from "@asterism-app/sdk/contracts";
import { PluginApiError } from "@asterism-app/sdk/runtime";
import { applicationVersion } from "../shared/application.ts";
import type { ApplicationService } from "../runtime/service.ts";
import { createHelperEndpoint } from "./helper.ts";
import {
  attachNdjsonReader,
  ipcClientFrameSchema,
  localIpcEndpointPath,
  localIpcProtocolVersion,
  localIpcSocketPath,
  writeIpcFrame,
  type IpcClientFrame,
  type LocalIpcEndpoint,
} from "./protocol.ts";

export interface LocalIpcServer {
  readonly endpoint: LocalIpcEndpoint;
  close(): Promise<void>;
}

function endAndDrain(stream: PassThrough): Promise<void> {
  if (stream.readableEnded || stream.destroyed) return Promise.resolve();
  return new Promise(resolveDrain => {
    const finish = () => {
      stream.off("end", finish);
      stream.off("close", finish);
      resolveDrain();
    };
    stream.once("end", finish);
    stream.once("close", finish);
    if (!stream.writableEnded) stream.end();
  });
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
  options: { readonly version?: string; readonly pid?: number; readonly helper?: string } = {},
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
  const helper = options.helper ? createHelperEndpoint(options.helper, socketPath, service.sessions.calls) : null;
  const server: Server = createServer(socket => {
    sockets.add(socket);
    let authenticated = false;
    let callback = false;
    let activeAbort: AbortController | null = null;
    let activeStdin: PassThrough | null = null;

    const cleanupConnection = () => {
      sockets.delete(socket);
      activeAbort?.abort(new Error("Local IPC client disconnected."));
      activeAbort = null;
      if (activeStdin && !activeStdin.writableEnded) activeStdin.end();
      activeStdin = null;
    };

    const fail = (code: string, message: string) => {
      writeIpcFrame(socket, { type: "error", code, message });
      socket.end();
    };

    const handleFrame = (frame: IpcClientFrame) => {
      if (callback) { socket.destroy(); return; }
      if (frame.type === "helper") {
        if (authenticated || !helper) { socket.destroy(); return; }
        callback = true;
        const controller = activeAbort = new AbortController();
        // A one-byte success marker precedes raw UTF-8 stdout. Never echo callback errors or payloads.
        void helper.run(socket, frame, controller.signal).then(result => {
          if (!socket.destroyed) socket.end(result === null ? "-" : `+${result}`);
        }, () => { if (!socket.destroyed) socket.end("-"); });
        return;
      }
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
        writeIpcFrame(socket, { type: "ready", version });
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
        writeIpcFrame(socket, { type: "result", data: service.sessions.entries.list() as unknown as Json });
        return;
      }
      if (frame.type === "list_commands") {
        writeIpcFrame(socket, { type: "result", data: service.sessions.headlessCommands.list() as unknown as Json });
        return;
      }
      if (frame.type === "resolve_command") {
        try {
          const resolved = service.sessions.headlessCommands.resolve(frame.target);
          writeIpcFrame(socket, { type: "result", data: resolved as unknown as Json });
        } catch (error) {
          const code = error instanceof PluginApiError ? error.code : "failed";
          const message = error instanceof Error ? error.message : String(error);
          writeIpcFrame(socket, { type: "error", code, message });
        }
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
        writeIpcFrame(socket, { type: "error", code, message });
      };

      if (frame.type === "run_task") {
        void (async () => {
          try {
            const cmd = service.sessions.headlessCommands.resolve(frame.target);
            const output = await service.sessions.headlessCommands.invokeTask(cmd.id, frame.input, { signal: controller.signal });
            writeIpcFrame(socket, { type: "result", data: { command: cmd.id, output } });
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
          writeIpcFrame(socket, { type: "stdout_data", data: buf.toString("base64") });
        });
        stderr.on("data", chunk => {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          writeIpcFrame(socket, { type: "stderr_data", data: buf.toString("base64") });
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
            await Promise.all([endAndDrain(stdout), endAndDrain(stderr)]);
            writeIpcFrame(socket, { type: "exit", code });
          } catch (error) {
            await Promise.all([endAndDrain(stdout), endAndDrain(stderr)]);
            reportError(error);
          } finally {
            if (activeStdin === stdin) activeStdin = null;
            if (!stdin.writableEnded) stdin.end();
            done();
          }
        })();
      }
    };

    attachNdjsonReader(
      socket,
      ipcClientFrameSchema,
      handleFrame,
      error => fail("invalid_request", error.message || "Invalid IPC frame."),
    );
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

  if (helper) service.sessions.calls.helperEndpoint = helper.bind;
  let closed = false;
  return {
    endpoint,
    async close() {
      if (closed) return;
      closed = true;
      if (helper) delete service.sessions.calls.helperEndpoint;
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
