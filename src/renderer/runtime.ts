import { connectionPortMessage, type RendererFrame, type RuntimeFrame } from "@asterism-app/runtime/shared/connection";
import { RuntimeClient } from "@asterism-app/runtime/shared/runtime-client";
import { ChannelClient } from "@asterism-app/runtime/shared/channel-client";
import { applicationBrand } from "@asterism-app/runtime/shared/application";
import { webAuthRevokedCloseCode } from "@asterism-app/runtime/shared/web-server";
import { decodeWireFrame, encodeWireFrame } from "@asterism-app/runtime/shared/wire-frame";
import { appMessages } from "./messages/app";
import { webAccessMessages } from "./messages/web-access";
import { getI18n } from "./shared/i18n";
import { host, isDesktopHost, publishWebRuntimeStatus } from "./host";
import { isBrowserSigningOut } from "./features/web-access/browser-auth";

/** The page's sole direct connection to the task process; established at module load, with requests queued in order until the port arrives. */
export const runtime = new RuntimeClient();
/** Object-level duplex channels; all end as disconnected when the connection becomes invalid. */
export const channels = new ChannelClient(runtime.channels);

const fail = (message: string) => { runtime.fail(message); channels.disconnect(); };

if (isDesktopHost) {
  window.addEventListener("message", event => {
    if (event.source !== window || event.data?.type !== connectionPortMessage) return;
    const port = event.ports[0];
    if (!port) { fail(`The workspace is unavailable. Restart ${applicationBrand.en} to reopen it.`); return; }
    runtime.attach({
      post: message => port.postMessage(message),
      onMessage: listener => { port.onmessage = message => listener(message.data as RuntimeFrame); },
      close: () => port.close(),
    });
    port.start();
  });
  host.onStatus(status => {
    if (status === "unavailable" || status === "stopping") fail(`The task runtime has stopped. Restart ${applicationBrand.en} to reopen the workspace.`);
  });
  // Register listeners before sending the request so the port cannot arrive before its receiver is ready.
  host.connectRuntime();
} else if (typeof window !== "undefined") {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const socket = new WebSocket(`${protocol}//${window.location.host}/_asterism/ws`);
  socket.binaryType = "arraybuffer";
  let failed = false;
  const disconnect = (message: string) => {
    if (failed) return;
    failed = true;
    publishWebRuntimeStatus("unavailable");
    fail(message);
  };
  socket.addEventListener("open", () => {
    publishWebRuntimeStatus("ready");
    runtime.attach({
      post: (message: RendererFrame) => {
        if (socket.readyState === WebSocket.OPEN) socket.send(encodeWireFrame(message));
      },
      onMessage: listener => {
        socket.addEventListener("message", event => {
          if (failed || !(event.data instanceof ArrayBuffer)) return;
          try { listener(decodeWireFrame(event.data) as RuntimeFrame); }
          catch (error) { console.error("Invalid runtime wire frame received.", error); }
        });
      },
      close: () => { if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) socket.close(); },
    });
  }, { once: true });
  socket.addEventListener("close", event => {
    if (isBrowserSigningOut()) return;
    const i18n = getI18n();
    const message = event.code === webAuthRevokedCloseCode
      ? webAccessMessages.browserAuthRevoked
      : webAccessMessages.browserDisconnected;
    disconnect(i18n.formatMessage(message, { app: i18n.formatMessage(appMessages.appName) }));
  }, { once: true });
  socket.addEventListener("error", () => {
    if (isBrowserSigningOut()) return;
    const i18n = getI18n();
    disconnect(i18n.formatMessage(webAccessMessages.browserConnectFailed, { app: i18n.formatMessage(appMessages.appName) }));
  }, { once: true });
}
