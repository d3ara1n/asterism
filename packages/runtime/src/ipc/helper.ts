import { spawn } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import type { Socket } from "node:net";
import { helperPeerSchema, type BindHelper, type HelperPeer } from "@asterism-app/sdk/runtime";
import type { CallRegistry } from "../plugins/calls.ts";
import type { IpcClientFrame } from "./protocol.ts";

/** Pass the accepted connection itself, not a PID from the request. The inspector never reads its payload. */
function inspectPeer(executable: string, socket: Socket, signal: AbortSignal): Promise<HelperPeer> {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, ["--inspect-peer"], {
      stdio: ["ignore", "pipe", "ignore", socket], signal, windowsHide: true,
      env: { ...process.env, ASTERISM_HELPER_ROUTE: undefined, ASTERISM_HELPER_SOCKET: undefined },
    });
    let output = "";
    child.stdout!.setEncoding("utf8").on("data", chunk => { output += chunk; });
    child.once("error", reject);
    child.once("close", code => {
      if (code !== 0) { reject(new Error("The Helper peer could not be verified.")); return; }
      try { resolve(helperPeerSchema.parse(JSON.parse(output))); }
      catch (error) { reject(error); }
    });
  });
}

/** Bind a route without exposing the desktop CLI token. Descendants may reuse it, but cannot retarget it. */
export function createHelperEndpoint(executable: string, socketPath: string, calls: CallRegistry) {
  const key = randomBytes(32);
  const sign = (...fields: string[]) => createHmac("sha256", key).update(JSON.stringify(fields)).digest("hex");
  const bind: BindHelper = (contract, { sessionId, id, kind }, context) => ({
    executable,
    env: {
      ASTERISM_HELPER_SOCKET: socketPath,
      ASTERISM_HELPER_ROUTE: JSON.stringify({
        signature: sign(sessionId, id, kind, contract, context), object: { sessionId, id, kind }, contract, context,
      }),
    },
  });
  return {
    bind,
    async run(socket: Socket, { route, args }: Extract<IpcClientFrame, { type: "helper" }>, signal: AbortSignal) {
      const { sessionId, id, kind } = route.object;
      if (route.signature !== sign(sessionId, id, kind, route.contract, route.context)) return null;
      const peer = await inspectPeer(executable, socket, signal);
      signal.throwIfAborted();
      return calls.invokeHelper(route.contract, { context: route.context, args, peer }, route.object, signal);
    },
  };
}
