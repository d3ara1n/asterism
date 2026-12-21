import type { HtmlPreviewMount } from "@asterism-app/sdk/renderer";
import { clientUuid } from "@asterism-app/runtime/shared/client-uuid";
import type { WebPreviewCommand, WebPreviewReply } from "@asterism-app/runtime/shared/html-preview";

/** The gateway owns mounts on the page's existing socket. A cancelled opening
 * gets no reply; closing the socket releases even mounts that already opened. */
export function webPreviewClient(send: (command: WebPreviewCommand) => void) {
  const pending = new Map<string, (url: string | null) => void>();
  return {
    mountDirectory(root: string, entry: string, signal?: AbortSignal): Promise<HtmlPreviewMount> {
      return new Promise((resolve, reject) => {
        signal?.throwIfAborted();
        const id = clientUuid();
        let disposed = false;
        const dispose = async () => {
          if (disposed) return;
          disposed = true;
          signal?.removeEventListener("abort", cancel);
          send({ kind: "html.unmount", id });
        };
        const cancel = () => {
          pending.delete(id);
          void dispose();
          reject(signal?.reason);
        };
        pending.set(id, url => {
          pending.delete(id);
          if (url) resolve({ url, dispose });
          else {
            signal?.removeEventListener("abort", cancel);
            reject(new Error("Web preview is unavailable."));
          }
        });
        signal?.addEventListener("abort", cancel, { once: true });
        try { send({ kind: "html.mount", id, root, entry }); }
        catch { pending.get(id)!(null); }
      });
    },
    receive(reply: WebPreviewReply) { pending.get(reply.id)?.(reply.url); },
    disconnect() { for (const finish of pending.values()) finish(null); },
  };
}
