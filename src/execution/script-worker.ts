import { parentPort, workerData } from "node:worker_threads";
import variant from "@jitl/quickjs-wasmfile-release-sync";
import { newQuickJSWASMModuleFromVariant, type QuickJSDeferredPromise, type QuickJSHandle, type QuickJSSyncVariant } from "quickjs-emscripten-core";
import type { ScriptInput, ScriptReply, ScriptRequest } from "./script-protocol.ts";

const port = parentPort!;
const input = workerData as ScriptInput;
const interrupt = new Int32Array(input.interrupt);
// The variant's NodeNext declaration exposes its CommonJS namespace; its ESM default is the variant.
const QuickJS = await newQuickJSWASMModuleFromVariant(variant as unknown as QuickJSSyncVariant);
/** Heap and native stack bounds for one script runtime. */
const MEMORY_LIMIT_BYTES = 256 * 1024 * 1024;
const STACK_LIMIT_BYTES = 1024 * 1024;
const runtime = QuickJS.newRuntime();
runtime.setMemoryLimit(MEMORY_LIMIT_BYTES);
runtime.setMaxStackSize(STACK_LIMIT_BYTES);
runtime.setInterruptHandler(() => Atomics.load(interrupt, 0) !== 0);
const vm = runtime.newContext();
const pending = new Map<number, QuickJSDeferredPromise>();
let nextId = 0;
let script: QuickJSHandle | undefined;
let wrap: QuickJSHandle | undefined;
let run: QuickJSHandle | undefined;
let closed = false;
const send = (message: ScriptRequest) => port.postMessage(message);

function close() {
  if (closed) return;
  closed = true;
  port.removeAllListeners("message");
  for (const promise of pending.values()) promise.dispose();
  pending.clear();
  if (wrap?.alive) wrap.dispose();
  if (run?.alive) run.dispose();
  script?.dispose();
  vm.dispose();
  runtime.dispose();
  port.close();
}
function fail(error: unknown) {
  send({ type: "error", message: error instanceof Error ? error.message : String(error) });
  close();
}
function errorText(handle: QuickJSHandle): string {
  const error = vm.dump(handle) as unknown;
  return typeof error === "object" && error !== null && "message" in error
    ? String(error.message) : String(error);
}
function pump() {
  try {
    const jobs = runtime.executePendingJobs();
    if (jobs.error) {
      const message = errorText(jobs.error);
      jobs.error.dispose();
      throw new Error(message);
    }
    const state = vm.getPromiseState(script!);
    if (state.type === "fulfilled") {
      const { value, files } = JSON.parse(vm.getString(state.value)) as Pick<Extract<ScriptRequest, { type: "done" }>, "value" | "files">;
      state.value.dispose();
      send({ type: "done", value, files });
      close();
    } else if (state.type === "rejected") {
      const message = errorText(state.error);
      state.error.dispose();
      throw new Error(message);
    } else if (!pending.size) {
      throw new Error("The script is waiting on a promise with no pending tool call.");
    }
  } catch (error) { fail(error); }
}

try {
  const postCall = (request: Omit<Extract<ScriptRequest, { type: "call" }>, "type" | "id">) => {
    const id = nextId++;
    const promise = vm.newPromise();
    pending.set(id, promise);
    send({ type: "call", id, ...request });
    return promise.handle;
  };
  const bridge = vm.newFunction("invoke", (name, args) =>
    postCall({ name: vm.getString(name), input: JSON.parse(vm.getString(args)) }));
  vm.setProp(vm.global, "__invoke", bridge);
  bridge.dispose();
  const resourceText = vm.newFunction("resourceText", (resource, tool, text) => postCall({
    name: "resource_call_text", input: { kind: "freeform", text: JSON.parse(vm.getString(text)) },
    address: { resourceId: JSON.parse(vm.getString(resource)), tool: JSON.parse(vm.getString(tool)) },
  }));
  vm.setProp(vm.global, "__resourceText", resourceText);
  resourceText.dispose();
  const logBridge = vm.newFunction("log", value => {
    send({ type: "log", value: JSON.parse(vm.getString(value)) });
    return vm.undefined;
  });
  vm.setProp(vm.global, "__log", logBridge);
  logBridge.dispose();
  // Capture JSON functions before user code runs. The bridge exchanges only JSON, never host objects.
  const bootstrap = vm.evalCode(`(() => {
    const invoke = globalThis.__invoke;
    delete globalThis.__invoke;
    const resourceText = globalThis.__resourceText;
    delete globalThis.__resourceText;
    const log = globalThis.__log;
    delete globalThis.__log;
    const parse = JSON.parse, stringify = JSON.stringify;
    const create = Object.create, freeze = Object.freeze;
    const logFailure = stringify("[Log serialization failed: value is not JSON-serializable.]");
    // Completion data is public; each call's model projection is associated by object identity only.
    const projections = new WeakMap();
    const getProjection = projections.get.bind(projections);
    const setProjection = projections.set.bind(projections);
    const fileTokens = new WeakMap();
    const getToken = fileTokens.get.bind(fileTokens);
    const setToken = fileTokens.set.bind(fileTokens);
    const attachedByToken = create(null);
    const attachedTokens = [];
    const serialize = (value, replaceUndefined) => {
      const pendingByToken = create(null);
      const pendingTokens = [];
      const text = stringify(value, (_key, entry) => {
        if (typeof entry === "object" && entry !== null) {
          const token = getToken(entry);
          if (token !== undefined) {
            let anchor = attachedByToken[token] ?? pendingByToken[token];
            if (anchor === undefined) {
              anchor = "[file:" + (attachedTokens.length + pendingTokens.length + 1) + "]";
              pendingByToken[token] = anchor;
              pendingTokens[pendingTokens.length] = token;
            }
            return anchor;
          }
        }
        return replaceUndefined && entry === undefined ? "[undefined]" : entry;
      });
      if (text !== undefined) {
        for (let i = 0; i < pendingTokens.length; i++) {
          const token = pendingTokens[i];
          attachedByToken[token] = pendingByToken[token];
          attachedTokens[attachedTokens.length] = token;
        }
      }
      return text;
    };
    const fileHandle = meta => {
      const handle = create(null);
      handle.mediaType = meta.mediaType;
      if (meta.filename !== undefined) handle.filename = meta.filename;
      if (meta.size !== undefined) handle.size = meta.size;
      freeze(handle);
      setToken(handle, meta.token);
      return handle;
    };
    globalThis.log = value => {
      let serialized;
      try {
        serialized = serialize(value, true);
      } catch {
        // A diagnostic replaces unrepresentable log values; script return serialization remains strict.
        serialized = undefined;
      }
      log(serialized ?? logFailure);
    };
    const result = async pending => {
      const reply = parse(await pending);
      const handles = [];
      for (let i = 0; i < reply.files.length; i++) handles[i] = fileHandle(reply.files[i]);
      setProjection(reply.result, { text: reply.text, files: handles });
      return reply.result;
    };
    const call = (name, value) => {
      const input = typeof value === "string" ? { kind: "freeform", text: value } : { kind: "structured", value };
      return result(invoke(name, stringify(input)));
    };
    const tools = create(null);
    for (const name of ${JSON.stringify(input.tools)}) {
      tools[name] = (args = {}) => call(name, args);
    }
    globalThis.tools = tools;
    globalThis.resources = {
      get: resource_id => new Proxy(create(null), {
        get: (_target, tool) => {
          // Keep JS promise assimilation and JSON serialization from invoking resource operations.
          if (typeof tool !== "string" || tool === "then" || tool === "toJSON") return undefined;
          return (input = {}) => {
            if (typeof input !== "string") return call("resource_call", { ...input, resource_id, tool });
            return result(resourceText(stringify(typeof resource_id === "string" ? resource_id : ""), stringify(tool), stringify(input)));
          };
        },
      }),
    };
    const projectionOf = (result, name) => {
      const projected = typeof result === "object" && result !== null ? getProjection(result) : undefined;
      if (projected === undefined) throw new TypeError(name + "() requires an original tool-call result from this script.");
      return projected;
    };
    globalThis.text = result => projectionOf(result, "text").text;
    globalThis.files = result => {
      const list = projectionOf(result, "files").files;
      const copy = [];
      for (let i = 0; i < list.length; i++) copy[i] = list[i];
      return copy;
    };
    return async run => {
      const returned = await run();
      const serialized = serialize(returned ?? null, false);
      if (serialized === undefined) throw new TypeError("Return value is not JSON-serializable.");
      return stringify({ value: parse(serialized), files: attachedTokens });
    };
  })()`, "resource-script-bootstrap.js");
  wrap = vm.unwrapResult(bootstrap);
  const evaluated = vm.evalCode(`(async () => {\n${input.code}\n})`, "resource-script.js");
  run = vm.unwrapResult(evaluated);
  const result = vm.callFunction(wrap, vm.undefined, run);
  run.dispose();
  wrap.dispose();
  script = vm.unwrapResult(result);
  port.on("message", (reply: ScriptReply) => {
    if (closed) return;
    const promise = pending.get(reply.id);
    if (!promise) return;
    pending.delete(reply.id);
    const value = vm.newString(JSON.stringify({ result: reply.result, text: reply.text, files: reply.files }));
    promise.resolve(value);
    value.dispose();
    promise.dispose();
    pump();
  });
  pump();
} catch (error) { fail(error); }
