import { clientUuid } from "./client-uuid.ts";
import { jsonSchema, type CallContract, type CallOptions, type CallScope, type EntryContract, type EntryOptions, type Json } from "@asterism-app/sdk/contracts";
import type { RendererCalls, RendererContentInput, RendererEntries } from "@asterism-app/sdk/renderer";
import type { z } from "zod";
import type { CallBridge } from "./connection.ts";

/** Requests and cancellation travel independently; no deadlines for in-process business waits or automatic submission replay. */
export class CallClient implements RendererCalls {
  private pending = new Map<string, { resolve(value: Json): void; reject(error: Error): void }>();
  private stopListening: () => void;
  private closed = false;
  constructor(private readonly bridge: CallBridge, private readonly content?: {
    input(contract: CallContract): RendererContentInput;
    scope(input: RendererContentInput | undefined, contract: CallContract): Promise<string | undefined>;
  }) {
    this.stopListening = bridge.onFrame(frame => {
      const pending = this.pending.get(frame.id);
      if (!pending) return;
      if (frame.type === "result") pending.resolve(frame.data);
      else if (frame.type === "error") pending.reject(Object.assign(new Error(frame.message), { code: frame.code, ...(frame.display && { display: frame.display }) }));
    });
  }
  input(contract: CallContract): RendererContentInput {
    if (!this.content) throw new Error("Content inputs are unavailable on this connection.");
    if (contract.scope !== "plugin") throw new Error("Call content inputs require a plugin-scoped contract.");
    return this.content.input(contract);
  }
  async invoke<Input extends z.ZodType<Json>, Output extends z.ZodType<Json>, S extends CallScope>(
    contract: CallContract<Input, Output, S>, input: NoInfer<z.input<Input>> & Json, options: CallOptions<NoInfer<S>, RendererContentInput>,
  ): Promise<z.output<Output>> {
    if (this.closed) throw new Error("The plugin connection is closed.");
    options.signal?.throwIfAborted();
    let contentScopeId: string | undefined;
    if (options.content) {
      if (!this.content) throw new Error("Content inputs are unavailable on this connection.");
      contentScopeId = await this.content.scope(options.content, contract);
      // While preparing content this call is not yet in the pending map drained by close().
      options.signal?.throwIfAborted();
      if (this.closed) throw new Error("The plugin connection is closed.");
    }
    const id = clientUuid();
    const wire = jsonSchema.parse(input);
    return new Promise<Json>((resolve, reject) => {
      const finish = (work: () => void) => {
        if (!this.pending.delete(id)) return;
        options.signal?.removeEventListener("abort", abort);
        work();
      };
      const abort = () => {
        try { this.bridge.send({ type: "cancel", id }); } catch { /* The current request reports disconnection. */ }
        finish(() => reject(options.signal?.reason ?? new Error("The call was cancelled.")));
      };
      this.pending.set(id, { resolve: value => finish(() => resolve(value)), reject: error => finish(() => reject(error)) });
      options.signal?.addEventListener("abort", abort, { once: true });
      try { this.bridge.send({ type: "invoke", id, contract: contract.id, object: options.object, input: wire, contentScopeId }); }
      catch { this.pending.get(id)?.reject(new Error("The plugin connection was lost.")); }
    }).then(value => contract.output.parse(value));
  }
  disconnect() {
    for (const pending of [...this.pending.values()]) pending.reject(new Error("The plugin connection was lost."));
  }
  close() {
    if (this.closed) return;
    this.closed = true; this.disconnect(); this.stopListening();
    try { this.bridge.send({ type: "reset" }); } catch { /* The connection is closed. */ }
  }
}

/** Renderer client for unified plugin entries, sharing the validated call bridge transport. */
export class EntryClient implements RendererEntries {
  private pending = new Map<string, { resolve(value: Json): void; reject(error: Error): void }>();
  private stopListening: () => void;
  private closed = false;
  constructor(private readonly bridge: CallBridge, private readonly content?: {
    input(contract: EntryContract): RendererContentInput;
    scope(input: RendererContentInput | undefined, contract: EntryContract): Promise<string | undefined>;
  }) {
    this.stopListening = bridge.onFrame(frame => {
      const pending = this.pending.get(frame.id);
      if (!pending) return;
      if (frame.type === "result") pending.resolve(frame.data);
      else pending.reject(Object.assign(new Error(frame.message), { code: frame.code, ...(frame.display && { display: frame.display }) }));
    });
  }
  input(contract: EntryContract): RendererContentInput {
    if (!this.content) throw new Error("Content inputs are unavailable on this connection.");
    return this.content.input(contract);
  }
  async invoke<Input extends z.ZodType<Json>, Output extends z.ZodType<Json>>(
    contract: EntryContract<Input, Output>, input: NoInfer<z.input<Input>> & Json, options: EntryOptions<RendererContentInput> = {},
  ): Promise<z.output<Output>> {
    if (this.closed) throw new Error("The plugin connection is closed.");
    options.signal?.throwIfAborted();
    let contentScopeId: string | undefined;
    if (options.content) {
      if (!this.content) throw new Error("Content inputs are unavailable on this connection.");
      contentScopeId = await this.content.scope(options.content, contract);
      options.signal?.throwIfAborted();
      if (this.closed) throw new Error("The plugin connection is closed.");
    }
    const id = clientUuid();
    const wire = jsonSchema.parse(input);
    return new Promise<Json>((resolve, reject) => {
      const finish = (work: () => void) => {
        if (!this.pending.delete(id)) return;
        options.signal?.removeEventListener("abort", abort);
        work();
      };
      const abort = () => {
        try { this.bridge.send({ type: "cancel", id }); } catch { /* The current request reports disconnection. */ }
        finish(() => reject(options.signal?.reason ?? new Error("The entry was cancelled.")));
      };
      this.pending.set(id, {
        resolve: value => finish(() => resolve(value)),
        reject: error => finish(() => reject(error)),
      });
      options.signal?.addEventListener("abort", abort, { once: true });
      try { this.bridge.send({ type: "invoke", id, contract: contract.id, input: wire, contentScopeId, entry: true }); }
      catch { this.pending.get(id)?.reject(new Error("The plugin connection was lost.")); }
    }).then(value => contract.output.parse(value));
  }
  disconnect() {
    for (const pending of [...this.pending.values()]) pending.reject(new Error("The plugin connection was lost."));
  }
  close() {
    if (this.closed) return;
    this.closed = true; this.disconnect(); this.stopListening();
  }
}
