import { utilityProcess } from "electron";
import { preparationMessageSchema, type PreparationProgress, type PreparationResult, type RecoveryAction } from "@asterism-app/runtime/shared/recovery.ts";
import { applicationBrand } from "@asterism-app/runtime/shared/application.ts";
import { observeProcess } from "./logging.ts";
import { migrateLegacyCredential } from "./legacy-credentials.ts";

export type PreparationAction = { kind: "prepare" } | RecoveryAction;

/** Only application restart is allowed until process exit is confirmed; recovery operations require exclusive access to the data directory. */
export class PreparationTerminationError extends Error {}

/** No startup deadline during work; the main process terminates after the final result and delivers it only after exit confirmation. */
export function prepareDataProcess(entry: string, root: string, version: string, action: PreparationAction, signal: AbortSignal,
  onHost: (status: "migrating" | "ready") => void = () => {},
  onProgress: (progress: PreparationProgress) => void = () => {},
  onFinalizing: () => void = () => {}, extraArguments: string[] = []): Promise<PreparationResult> {
  signal.throwIfAborted();
  const args = [root, version, action.kind, ...(action.kind === "restore" ? [action.point] : []), ...extraArguments];
  console.info(`Data preparation starting. action=${action.kind}`);
  return new Promise((resolve, reject) => {
    const child = utilityProcess.fork(entry, args, { serviceName: `${applicationBrand.en} data preparation`, stdio: "pipe" });
    observeProcess(child, "preparation", root);
    let result: PreparationResult | undefined, failure: Error | undefined;
    let stopping = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      if (stopping) return;
      stopping = true;
      console.info("Data preparation process termination requested.");
      timer = setTimeout(() => {
        signal.removeEventListener("abort", abort);
        const error = new PreparationTerminationError("Data preparation process did not exit within 5 seconds of termination. Restart the application before trying again.");
        console.error(error);
        reject(error);
      }, 5_000);
      child.kill();
    };
    const abort = () => { failure = new Error("Data preparation was cancelled."); stop(); };
    signal.addEventListener("abort", abort, { once: true });
    child.on("message", raw => {
      if (stopping) return;
      if (action.kind === "prepare" && raw?.kind === "credential.migrate") {
        void migrateLegacyCredential(raw).then(response => {
          if (response && !stopping) {
            try { child.postMessage(response); } catch { /* Preparation has exited. */ }
          }
        });
        return;
      }
      try {
        const message = preparationMessageSchema.parse(raw);
        if (message.kind === "host") {
          console.info(`Host storage status received. status=${message.status}`);
          onHost(message.status);
        } else if (message.kind === "progress") onProgress(message);
        else {
          if (message.kind === "result") {
            result = message.result;
            console.info(`Data preparation result received. ok=${result.ok}`);
            if (!result.ok) console.error(`Data preparation failed. ${result.error}`);
          } else {
            failure = new Error(message.error);
            console.error("Data preparation failed.", failure);
          }
          onFinalizing();
          stop();
        }
      } catch (error) {
        failure = error instanceof Error ? error : new Error(String(error));
        console.error("Data preparation message handling failed.", failure);
        stop();
      }
    });
    child.once("error", error => { failure = new Error(String(error)); stop(); });
    child.once("exit", code => {
      signal.removeEventListener("abort", abort);
      clearTimeout(timer);
      // Intentional termination after the final result allows nonzero exit codes; premature exit always fails.
      if (failure || !result) reject(failure ?? new Error(`Data preparation exited before delivering its result. code=${code}`));
      else resolve(result);
    });
  });
}
