import { randomUUID } from "node:crypto";
import { Menu, MessageChannelMain, protocol, shell, type BrowserWindow } from "electron";
import { z } from "zod";
import { externalWebUrl } from "@asterism-app/ui/links";
import { connectionRequestChannel } from "@asterism-app/runtime/shared/connection.ts";
import { desktopMediaPrefix, mediaScheme } from "@asterism-app/runtime/shared/media.ts";
import { rendererFailureChannel, rendererFailureSchema } from "@asterism-app/runtime/shared/renderer-failure.ts";
import { startupGetChannel } from "@asterism-app/runtime/shared/startup.ts";
import { recordRendererFailure } from "./logging.ts";
import { servePreferences } from "./ui-state.ts";
import { serveFileSaves } from "./file-save.ts";
import type { RuntimeHost } from "./runtime-host.ts";
import type { StartupCoordinator } from "./startup-coordinator.ts";

export type TrustedFrame = (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => boolean;

// The protocol is shared by the default Electron session. Only live desktop page ports own desktop URLs.
const desktopConnections = new Set<string>();

export function serveDesktopMedia(runtime: RuntimeHost): void {
  const mediaId = z.uuid();
  protocol.handle(mediaScheme, request => {
    const [connectionId, id, extra] = request.url.slice(desktopMediaPrefix.length).split("/");
    if (!request.url.startsWith(desktopMediaPrefix) || !desktopConnections.has(connectionId) ||
        extra !== undefined || !mediaId.safeParse(id).success) return new Response(null, { status: 404 });
    return runtime.media(connectionId, id, {
      method: request.method,
      range: request.headers.get("Range") ?? undefined,
      signal: request.signal,
    });
  });
}

/** Each application page owns its IPC handlers and direct runtime port for the lifetime of its document. */
export function serveRendererPage(window: BrowserWindow, url: string, runtime: RuntimeHost, startup: StartupCoordinator,
  onFailure?: (message: string) => void) {
  const contents = window.webContents;
  const trusted: TrustedFrame = event => event.sender === contents &&
    event.senderFrame === contents.mainFrame && event.senderFrame?.url === url;
  serveFileSaves(window, trusted);
  servePreferences(contents, trusted);
  contents.setWindowOpenHandler(({ url }) => {
    const external = externalWebUrl(url);
    if (external) void shell.openExternal(external).catch(() => console.error("External link could not be opened."));
    return { action: "deny" };
  });
  contents.on("will-navigate", event => event.preventDefault());
  contents.on("will-attach-webview", event => event.preventDefault());
  contents.on("context-menu", (_event, { frame, isEditable, editFlags }) => {
    if (!isEditable || frame !== contents.mainFrame) return;
    Menu.buildFromTemplate([
      { role: "undo", enabled: editFlags.canUndo },
      { role: "redo", enabled: editFlags.canRedo },
      { type: "separator" },
      { role: "cut", enabled: editFlags.canCut },
      { role: "copy", enabled: editFlags.canCopy },
      { role: "paste", enabled: editFlags.canPaste },
      { type: "separator" },
      { role: "selectAll", enabled: editFlags.canSelectAll },
    ]).popup({ window });
  });
  contents.ipc.on(rendererFailureChannel, (event, raw: unknown) => {
    if (!trusted(event)) return;
    const parsed = rendererFailureSchema.safeParse(raw);
    if (!parsed.success) { console.error("Invalid renderer failure report.", parsed.error.message); return; }
    recordRendererFailure(parsed.data, event.sender.getOSProcessId());
    onFailure?.(parsed.data.message);
  });
  contents.ipc.handle(startupGetChannel, event => {
    if (!trusted(event)) throw new Error("Untrusted application frame.");
    return startup.state;
  });

  let connection: string | null = null;
  const disconnect = () => {
    if (!connection) return;
    desktopConnections.delete(connection);
    runtime.disconnect(connection);
    connection = null;
  };
  contents.ipc.on(connectionRequestChannel, event => {
    if (!trusted(event)) return;
    disconnect();
    const { port1, port2 } = new MessageChannelMain();
    const id = randomUUID();
    if (runtime.connect(id, port1)) {
      connection = id;
      desktopConnections.add(id);
      event.sender.postMessage(connectionRequestChannel, null, [port2]);
    } else {
      port1.close(); port2.close();
      event.sender.postMessage(connectionRequestChannel, null);
    }
  });
  // A cancelled reload retains its live connection.
  contents.on("did-navigate", disconnect);
  contents.on("render-process-gone", disconnect);
  contents.once("destroyed", disconnect);
  return trusted;
}
