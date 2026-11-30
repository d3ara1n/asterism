import { createServer, type RequestListener, type Server } from "node:http";
import { callbackPageSecurityPolicy, invalidPage, receivedPage } from "./callback-page.ts";

const host = "127.0.0.1";
export const authorizationTimeoutMs = 5 * 60_000;

/** A single-use browser return. The caller owns the OAuth exchange and the time allowed for it. */
export function loopbackCallback({ port, path, state, signal }: { port: number; path: string; state: string; signal: AbortSignal }) {
  let resolve!: (params: URLSearchParams) => void, reject!: (reason: unknown) => void;
  const result = new Promise<URLSearchParams>((done, failed) => { resolve = done; reject = failed; });
  void result.catch(() => {});
  let opening: Promise<string> | undefined, closing: Promise<void> | undefined;
  let completed = false, received = false;
  let closeReason: unknown;
  let server: Server | undefined;
  const receive: RequestListener = (request, response) => {
    let url: URL | undefined;
    try { url = new URL(request.url ?? "/", `http://${host}`); } catch { /* Invalid request target. */ }
    const headers = {
      "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": callbackPageSecurityPolicy,
      "Referrer-Policy": "no-referrer", "Cache-Control": "no-store", Connection: "close",
    };
    if (completed || received || request.method !== "GET" || url?.pathname !== path || url.searchParams.get("state") !== state) {
      response.writeHead(400, headers).end(invalidPage);
      return;
    }
    received = true;
    response.writeHead(200, headers).end(receivedPage, () => {
      completed = true;
      resolve(url.searchParams);
      void close();
    });
  };
  const abort = () => { void close(signal.reason); };
  function close(reason: unknown = new Error("Authorization was cancelled.")): Promise<void> {
    signal.removeEventListener("abort", abort);
    if (!completed) {
      completed = true;
      closeReason = reason;
      reject(reason);
    }
    return closing ??= Promise.resolve(opening).catch(() => {}).then(() => {
      const listener = server;
      if (!listener?.listening) return;
      return new Promise<void>(done => {
        listener.close(() => done());
        listener.closeAllConnections();
      });
    });
  }
  if (signal.aborted) abort();
  else signal.addEventListener("abort", abort, { once: true });

  function start(): Promise<string> {
    if (completed) return Promise.reject(closeReason ?? new Error("Authorization has already finished."));
    if (opening) return opening;
    const listener = server = createServer(receive);
    opening = new Promise<string>((done, failed) => {
      listener.once("error", failed);
      listener.listen(port, host, () => {
        if (completed) { failed(closeReason); return; }
        if (port) { done(`http://${host}:${port}${path}`); return; }
        const address = listener.address();
        if (!address || typeof address === "string") failed(new Error("The local authorization address is unavailable."));
        else done(`http://${host}:${address.port}${path}`);
      });
    });
    void opening.catch(error => { void close(error); });
    return opening;
  }
  return { start, result, close };
}
