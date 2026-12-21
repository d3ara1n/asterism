import type { MessagePortMain } from "electron";
import type { MediaReply } from "../shared/media-port.ts";

export function mediaResponse(port: MessagePortMain, signal?: AbortSignal): Promise<Response> {
  return new Promise((resolve, reject) => {
    let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
    let finishPull: (() => void) | undefined;
    const close = () => {
      signal?.removeEventListener("abort", abort);
      port.removeAllListeners();
      port.close();
      finishPull?.();
    };
    const fail = (error: unknown) => {
      if (controller) controller.error(error);
      else reject(error);
      close();
    };
    const abort = () => fail(signal?.reason);
    signal?.addEventListener("abort", abort);
    port.once("close", () => fail(new Error("Media source disconnected.")));
    port.on("message", ({ data }: { data: MediaReply }) => {
      if (data.kind === "head") {
        const body = data.body ? new ReadableStream<Uint8Array>({
          start(target) { controller = target; },
          pull() {
            return new Promise<void>(done => {
              finishPull = done;
              port.postMessage("pull");
            });
          },
          // Electron destroys the response stream on disconnect even when request.signal stays live.
          cancel: close,
        }, { highWaterMark: 0 }) : null;
        resolve(new Response(body, { status: data.status, headers: data.headers }));
        if (!body) close();
      } else if (data.kind === "chunk") {
        controller!.enqueue(data.bytes);
        finishPull!();
      } else {
        controller!.close();
        close();
      }
    });
    port.start();
  });
}
