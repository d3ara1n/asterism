import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it } from "vitest";
import { PluginApiError } from "@asterism-app/sdk/runtime";
import { connectLocalIpc } from "./client.ts";
import {
  attachNdjsonReader,
  ipcServerFrameSchema,
  localIpcEndpointPath,
  localIpcProtocolVersion,
  localIpcSocketPath,
  reconstructIpcError,
  type IpcServerFrame,
} from "./protocol.ts";

describe("local IPC protocol framing and handshake", () => {
  const dirs: string[] = [];
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length) await cleanups.pop()!();
    while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
  });

  it("preserves multi-byte UTF-8 characters split across raw socket chunks", () => {
    const stream = new PassThrough();
    const frames: IpcServerFrame[] = [];
    const errors: Error[] = [];
    attachNdjsonReader(
      stream as unknown as Socket,
      ipcServerFrameSchema,
      frame => frames.push(frame),
      error => errors.push(error),
    );

    const payload = Buffer.from(`${JSON.stringify({ type: "result", data: { text: "星图测试🚀边界切分" } })}\n`, "utf8");
    // Split directly inside a 3-byte Chinese UTF-8 character ("测" starts after "星图").
    const splitAt = payload.indexOf(Buffer.from("测", "utf8")) + 1;
    stream.write(payload.subarray(0, splitAt));
    stream.write(payload.subarray(splitAt));
    stream.end();

    expect(errors).toEqual([]);
    expect(frames).toEqual([{ type: "result", data: { text: "星图测试🚀边界切分" } }]);
  });

  it("reconstructs PluginApiError codes while leaving generic errors as Error", () => {
    const apiErr = reconstructIpcError("not_found", "Unknown command: foo");
    expect(apiErr).toBeInstanceOf(PluginApiError);
    expect((apiErr as PluginApiError).code).toBe("not_found");
    expect(apiErr.message).toBe("Unknown command: foo");

    const generic = reconstructIpcError("failed", "Boom");
    expect(generic).toBeInstanceOf(Error);
    expect(generic).not.toBeInstanceOf(PluginApiError);
  });

  it("times out cleanly when a peer accepts the socket but never replies to the auth handshake", async () => {
    const root = mkdtempSync(join(tmpdir(), "asterism-ipc-timeout-"));
    dirs.push(root);
    const socketPath = localIpcSocketPath(root);
    const sockets = new Set<Socket>();
    const server = createServer(socket => {
      sockets.add(socket);
      socket.on("close", () => sockets.delete(socket));
    });
    await new Promise<void>(resolveListen => server.listen(socketPath, resolveListen));
    cleanups.push(async () => {
      for (const s of sockets) s.destroy();
      await new Promise<void>(resolveClose => server.close(() => resolveClose()));
      if (process.platform !== "win32") rmSync(socketPath, { force: true });
    });

    writeFileSync(localIpcEndpointPath(root), JSON.stringify({
      protocolVersion: localIpcProtocolVersion,
      version: "0.1.0",
      pid: process.pid,
      socketPath,
      token: "a".repeat(32),
      startedAt: new Date().toISOString(),
    }));

    await expect(connectLocalIpc(root, { timeoutMs: 80 })).rejects.toThrow(/Timed out authenticating/u);
  });
});
