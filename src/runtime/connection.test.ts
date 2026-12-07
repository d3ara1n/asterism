import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { defineAction, defineCreation, defineData, pluginNamespace } from "@asterism-app/sdk/contracts";
import { definePlugin } from "@asterism-app/sdk/runtime";
import { ApplicationService } from "./service.ts";
import { RendererConnection } from "./connection.ts";
import type { ConnectionPort, RendererFrame, RuntimeFrame } from "../shared/connection.ts";

const ns = pluginNamespace("asterism.test");
const Item = ns.resource("item", z.object({}));
const View = defineData(ns.name("view"), z.object({}));
const CreateItem = defineCreation(Item, { id: ns.name("create"), schema: z.object({}) });
const AttachItem = defineAction(Item, { id: ns.name("attach"), schema: z.object({}) });
const testPlugin = definePlugin({
  namespace: ns,
  setup() {
    return {
      resources: [{
        resource: Item,
        records: [],
        creation: { contract: CreateItem, create: () => ({ title: "Item", data: {} }) },
        actions: [{ contract: AttachItem, execute: async () => {} }],
        project: () => ({ contract: View, data: {} }),
        inspect: async () => ({}),
      }],
    };
  },
});

function makePort(): {
  port: ConnectionPort<RendererFrame, RuntimeFrame>;
  send(frame: RendererFrame): void;
  nextResponse(id: number): Promise<Extract<RuntimeFrame, { kind: "response" }>["result"]>;
} {
  let receive: ((frame: RendererFrame) => void) | undefined;
  const pending = new Map<number, (result: Extract<RuntimeFrame, { kind: "response" }>["result"]) => void>();
  const port: ConnectionPort<RendererFrame, RuntimeFrame> = {
    post(frame) {
      if (frame.kind === "response") {
        const resolve = pending.get(frame.id);
        pending.delete(frame.id);
        resolve?.(frame.result);
      }
    },
    onMessage(listener) { receive = listener; },
    close() {},
  };
  return {
    port,
    send(frame) { receive?.(frame); },
    nextResponse(id) { return new Promise(resolve => { pending.set(id, resolve); }); },
  };
}

const tempRoots: string[] = [];
afterEach(() => {
  for (const dir of tempRoots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("RendererConnection content transfer isolation", () => {
  it("closing one connection keeps another connection's content input scope usable", async () => {
    const root = mkdtempSync(join(tmpdir(), "asterism-connection-"));
    tempRoots.push(root);
    const service = new ApplicationService(root, { plugins: [testPlugin] });
    const firstPort = makePort();
    const secondPort = makePort();
    const first = new RendererConnection(service, firstPort.port);
    const second = new RendererConnection(service, secondPort.port);
    try {
      const target = { kind: "resource" as const, contractId: CreateItem.id, resourceKind: Item.kind };
      const open1 = firstPort.nextResponse(1);
      firstPort.send({ kind: "request", id: 1, service: "content", command: { type: "input.open", target } });
      const opened1 = await open1;
      expect(opened1).toMatchObject({ ok: true, reply: { kind: "input" } });
      const scope1 = (opened1 as { ok: true; reply: { kind: "input"; scopeId: string } }).reply.scopeId;

      const open2 = secondPort.nextResponse(1);
      secondPort.send({ kind: "request", id: 1, service: "content", command: { type: "input.open", target } });
      const opened2 = await open2;
      expect(opened2).toMatchObject({ ok: true, reply: { kind: "input" } });

      // Closing the second connection must not reset the first connection's staged content scope.
      second.close();

      const begin1 = firstPort.nextResponse(2);
      firstPort.send({ kind: "request", id: 2, service: "content", command: { type: "upload.begin", scopeId: scope1 } });
      const begun = await begin1;
      expect(begun).toMatchObject({ ok: true, reply: { kind: "upload" } });
    } finally {
      first.close();
      second.close();
      await service.close();
    }
  });
});
