import { Worker } from "node:worker_threads";
import { defaultToolModel, modelInputText, toolCompletion, type Json, type ModelFilePart, type ToolModelOutput, type ToolOutcome, type ToolReport } from "@asterism-app/sdk/contracts";
import type { CallResult } from "../tools/contract.ts";
import { resourceToolName, ResourceScriptResult, scriptFileAnchor, type ScriptCall } from "../tools/core.ts";
import type { PendingCall, ToolObserver } from "./core.ts";
import type { ScriptFileMeta, ScriptInput, ScriptReply, ScriptRequest, ScriptResourceAddress } from "./script-protocol.ts";

type ScriptData = { calls: ScriptCall[]; logs: Json[]; value?: Json; files?: ModelFilePart[] };
interface ScriptOptions {
  id: string;
  code: string;
  timeout?: number;
  tools: string[];
  signal: AbortSignal;
  publish(data: Json): void;
  execute(call: PendingCall, signal: AbortSignal, observer: ToolObserver, address?: ScriptResourceAddress): Promise<ToolOutcome>;
}

/** Drops absent fields so summaries hold JSON values and later updates never erase earlier facts. */
function defined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, field]) => field !== undefined)) as Partial<T>;
}
/** Identity, timing, and diagnostics of a child outcome; arguments, data, and model output stay out of history. */
function settledSummary(outcome: ToolOutcome): Partial<ScriptCall> {
  return defined({
    kind: outcome.kind, implementation: outcome.implementation, resource: outcome.resource,
    startedAt: outcome.startedAt, finishedAt: outcome.finishedAt,
    error: "error" in outcome ? outcome.error : undefined,
    message: "message" in outcome ? outcome.message : undefined,
  });
}

/** The script owns its VM and outstanding calls; resources operated on retain their own lifetime. */
export async function executeResourceScript(options: ScriptOptions): Promise<CallResult> {
  const calls: ScriptCall[] = [];
  const logs: Json[] = [];
  const reports: ToolReport[] = [];
  const controller = new AbortController();
  const signal = AbortSignal.any([options.signal, controller.signal]);
  const interrupt = new SharedArrayBuffer(4);
  const active = new Set<Promise<void>>();
  const fileRegistry = new Map<number, ModelFilePart>();
  let nextFileToken = 0;
  const snapshot = (): ScriptData => ({ calls: calls.map(call => ({ ...call })), logs: [...logs] });
  const publish = () => options.publish(ResourceScriptResult.schema.parse(snapshot()));
  let stop: (result: CallResult) => void = () => {};
  let finished = false;
  let value: Json | undefined;
  let files: ModelFilePart[] = [];
  let completion: CallResult;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let worker: Worker | undefined;
  const abort = () => stop({ kind: "cancelled", message: "Script execution was cancelled." });
  publish();
  try {
    completion = await new Promise<CallResult>(resolve => {
      stop = result => {
        if (finished) return;
        finished = true;
        Atomics.store(new Int32Array(interrupt), 0, 1);
        controller.abort();
        resolve(result);
      };
      if (options.signal.aborted) { abort(); return; }
      options.signal.addEventListener("abort", abort, { once: true });
      if (options.timeout !== undefined) timer = setTimeout(() => stop({
        kind: "failed", error: { code: "script_timeout", message: `Script execution exceeded ${options.timeout} s.` },
      }), options.timeout * 1000);
      const input: ScriptInput = { code: options.code, tools: options.tools, interrupt };
      worker = new Worker(new URL(import.meta.url.endsWith(".ts") ? "./script-worker.ts" : "./script-worker.js", import.meta.url), { workerData: input });
      worker.on("error", error => stop({ kind: "failed", error: {
        code: "script_failed", message: error instanceof Error ? error.message : String(error),
      } }));
      worker.on("exit", code => stop({ kind: "failed", error: { code: "script_worker_exit", message: `Script worker exited before returning a result (code ${code}).` } }));
      worker.on("message", (message: ScriptRequest) => {
        if (finished) return;
        if (message.type === "done") {
          const resolved: ModelFilePart[] = [];
          for (const token of message.files) {
            const part = fileRegistry.get(token);
            if (!part) {
              stop({ kind: "failed", error: { code: "script_failed", message: "Script returned an unknown file reference." } });
              return;
            }
            resolved.push(part);
          }
          value = message.value;
          files = resolved;
          stop({ kind: "succeeded", data: null });
        } else if (message.type === "error") {
          stop({ kind: "failed", error: { code: "script_failed", message: message.message } });
        } else if (message.type === "log") {
          logs.push(message.value);
          publish();
        } else {
          const call: PendingCall = { callId: `${options.id}/${message.id}`, name: message.name, input: message.input };
          const summary: ScriptCall = { id: call.callId, name: call.name, kind: "queued", ...defined({ tool: message.address?.tool ?? resourceToolName(call.name, call.input) }) };
          calls.push(summary);
          const task = (async () => {
            const outcome = await options.execute(call, signal, {
              prepared(_call, info) { Object.assign(summary, defined(info)); publish(); },
              started(_call, info) { Object.assign(summary, defined(info), { kind: "running" }); publish(); },
            }, message.address);
            Object.assign(summary, settledSummary(outcome));
            if ((outcome.kind === "succeeded" || outcome.kind === "partial") && outcome.reports?.length) {
              for (const entry of outcome.reports) {
                reports.push({
                  ...entry,
                  ...(entry.resource === undefined && outcome.resource ? { resource: outcome.resource } : {}),
                  ...(entry.partial === undefined && outcome.kind === "partial" ? { partial: true } : {}),
                });
              }
            }
            publish();
            if (!finished) {
              const childFiles: ScriptFileMeta[] = [];
              for (const part of outcome.model) {
                if (part.kind !== "file") continue;
                const token = nextFileToken++;
                fileRegistry.set(token, part);
                childFiles.push({
                  token,
                  mediaType: part.mediaType,
                  ...(part.filename !== undefined ? { filename: part.filename } : {}),
                  ...(part.size !== undefined ? { size: part.size } : {}),
                });
              }
              worker!.postMessage({
                id: message.id, result: toolCompletion(outcome),
                text: modelInputText(outcome.model),
                files: childFiles,
              } satisfies ScriptReply);
            }
          })().catch(error => {
            const diagnostic = { code: "script_dispatch_failed", message: error instanceof Error ? error.message : String(error) };
            if (summary.kind === "queued" || summary.kind === "running")
              Object.assign(summary, { kind: "failed", error: diagnostic, finishedAt: Date.now() });
            stop({ kind: "failed", error: diagnostic });
          });
          active.add(task);
          void task.finally(() => active.delete(task));
        }
      });
    });
  } catch (error) {
    completion = { kind: "failed", error: { code: "script_failed", message: error instanceof Error ? error.message : String(error) } };
  } finally {
    clearTimeout(timer);
    options.signal.removeEventListener("abort", abort);
    Atomics.store(new Int32Array(interrupt), 0, 1);
    controller.abort();
    await worker?.terminate();
    await Promise.all(active);
  }
  return {
    ...completion,
    data: {
      ...snapshot(),
      ...(value === undefined ? {} : { value }),
      ...(completion.kind === "succeeded" && files.length ? { files } : {}),
    },
    ...(reports.length ? { reports } : {}),
  } as CallResult;
}

/** Project diagnostics from the settled summaries without exposing child data or changing the stored result. */
export function scriptToModel(data: Json): ToolModelOutput {
  const { calls, logs, value, files } = ResourceScriptResult.schema.parse(data);
  const errors = calls
    .filter(call => call.kind !== "succeeded" && call.kind !== "running" && call.kind !== "queued")
    .map(({ id, name, tool, resource, kind, error, message }) => ({
      callId: id, tool: tool ?? name, kind,
      ...(resource ? { resource: { id: resource.id, title: resource.title } } : {}),
      ...(error ? { code: error.code, message: error.message } : message !== undefined ? { message } : {}),
    }));
  const text = defaultToolModel({ result: value ?? null, logs, errors });
  if (!files?.length) return text;
  return [
    { kind: "text", text },
    ...files.flatMap((file, index) => [{ kind: "text" as const, text: scriptFileAnchor(index) }, file]),
  ];
}
