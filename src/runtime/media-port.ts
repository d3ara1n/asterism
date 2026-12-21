import type { MessagePortMain } from "electron";
import { planMediaResponse, type MediaRequest, type MediaSource } from "@asterism-app/runtime/shared/media.ts";
import type { MediaReply } from "../shared/media-port.ts";

export function serveMedia(port: MessagePortMain, source: MediaSource | undefined, request: MediaRequest): void {
  const send = (message: MediaReply) => port.postMessage(message);
  if (!source || source.signal.aborted) {
    send({ kind: "head", plan: { status: 404, headers: { "Cache-Control": "no-store" } } });
    port.close();
    return;
  }
  const plan = planMediaResponse(source.size, source.mediaType, request.method, request.range);
  send({ kind: "head", plan });
  const { range } = plan;
  if (!range) { port.close(); return; }

  let reader: AsyncIterator<Uint8Array> | undefined;
  let closed = false;
  const close = () => {
    closed = true;
    source.signal.removeEventListener("abort", close);
    port.removeAllListeners();
    port.close();
    void reader?.return?.().catch(error => console.error("Media reader cleanup failed.", error));
  };
  const pull = async () => {
    try {
      reader ??= source.open(range)[Symbol.asyncIterator]();
      const chunk = await reader.next();
      if (closed) return;
      if (chunk.done) {
        reader = undefined;
        send({ kind: "end" });
        close();
      } else {
        send({ kind: "chunk", bytes: chunk.value });
        port.once("message", pull);
      }
    } catch (error) {
      if (closed) return;
      console.error("Media read failed.", error);
      close();
    }
  };
  source.signal.addEventListener("abort", close);
  port.once("close", close);
  port.once("message", pull);
  port.start();
}
