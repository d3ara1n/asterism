import { fork, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { unpackedArchivePath } from "@asterism-app/runtime/plugins/package-modules.ts";
import type { RasterRenderer, RasterRequest, RasterResult } from "@asterism-app/runtime/shared/raster.ts";

interface Job {
  request: RasterRequest;
  signal: AbortSignal;
  resolve(result: RasterResult): void;
  reject(reason: unknown): void;
  cancel(): void;
}

function decode(worker: ChildProcess, job: Job): Promise<RasterResult> {
  return new Promise((resolve, reject) => {
    function cleanup() {
      worker.off("message", complete);
      worker.off("error", fail);
      worker.off("close", closed);
      job.signal.removeEventListener("abort", abort);
    }
    function complete(result: RasterResult) { cleanup(); resolve(result); }
    function fail(error: Error) { cleanup(); reject(error); }
    function closed() { fail(new Error("The media decoder stopped.")); }
    function abort() { worker.kill(); }
    worker.once("message", complete);
    worker.once("error", fail);
    worker.once("close", closed);
    job.signal.addEventListener("abort", abort, { once: true });
    worker.send(job.request);
  });
}

/** One decoder per burst of work. Serialize across viewers so a history full of images
 * cannot multiply the peak cost of decoding a full-resolution source. */
export function createRasterRenderer(executable: string): RasterRenderer {
  const entry = fileURLToPath(new URL("./raster-worker.js", import.meta.url));
  const waiting = new Set<Job>();
  let busy = false;
  async function drain() {
    busy = true;
    let worker: ChildProcess | undefined;
    while (waiting.size) {
      const job = waiting.values().next().value!;
      waiting.delete(job);
      job.signal.removeEventListener("abort", job.cancel);
      try {
        worker ??= fork(unpackedArchivePath(entry) ?? entry, {
          execPath: executable, execArgv: [], serialization: "advanced",
          env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
        });
        const result = await decode(worker, job);
        job.signal.throwIfAborted();
        job.resolve(result);
      } catch (error) {
        job.reject(job.signal.aborted ? job.signal.reason : error);
      }
      // Never start a second native decoder while the previous process is exiting.
      if (worker && (!waiting.size || job.signal.aborted || !worker.connected)) {
        if (worker.exitCode === null && worker.signalCode === null && worker.pid) {
          const closed = new Promise<void>(resolve => worker!.once("close", () => resolve()));
          worker.kill();
          await closed;
        }
        worker = undefined;
      }
    }
    busy = false;
  }
  return (request, signal) => new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const job: Job = { request, signal, resolve, reject, cancel() {
      waiting.delete(job);
      reject(signal.reason);
    } };
    waiting.add(job);
    signal.addEventListener("abort", job.cancel, { once: true });
    if (!busy) void drain();
  });
}
