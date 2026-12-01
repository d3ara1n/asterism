import { expect, it, vi } from "vitest";
import { McpToolExchange } from "@asterism-app/sdk/contracts";
import { implementTransformer } from "@asterism-app/sdk/runtime";
import { TransformerRegistry } from "../transformers.ts";
import { callMcpExchange } from "./mcp-exchange.ts";

const target = { serverId: "files", toolName: "read" };
it("keeps remote paths off the local progress and result surfaces across two mappings", async () => {
  const mount = (from: string, to: string) => implementTransformer(McpToolExchange, { id: to, open() {
    const paths = new Map<string, string>();
    return {
      outbound(args) { if (args.path === from) { paths.set(to, from); return { ...args, path: to }; } return args; },
      progress(p) { return { ...p, message: paths.get(p.message!) ?? p.message }; },
      inbound(r) { return { ...r, content: r.content.map(p => p.type === "text" ? { ...p, text: paths.get(p.text) ?? p.text } : p) }; },
    };
  } });
  const registry = new TransformerRegistry([mount("/local/a", "/shared/a"), mount("/shared/a", "/container/a")]);
  const progress = vi.fn();
  const response = await callMcpExchange(registry, target, { path: "/local/a" }, new AbortController().signal, progress, async (args, _signal, report) => {
    expect(args.path).toBe("/container/a");
    report({ progress: 1, message: String(args.path) });
    return { content: [{ type: "text", text: String(args.path) }] };
  });
  expect(progress).toHaveBeenCalledWith({ progress: 1, message: "/local/a" });
  expect(response.content).toEqual([{ type: "text", text: "/local/a" }]);
});
it("surfaces a progress transformation failure even if the transport ignores it and returns success", async () => {
  const registry = new TransformerRegistry([implementTransformer(McpToolExchange, { id: "broken", open: () => ({
    outbound: v => v, inbound: v => v, progress() { throw new Error("Cannot decode progress"); },
  }) })]);
  const progress = vi.fn();
  await expect(callMcpExchange(registry, target, {}, new AbortController().signal, progress, async (_args, signal, report) => {
    report({ progress: 1, message: "remote" });
    expect(signal.aborted).toBe(true);
    return { content: [] };
  })).rejects.toThrow("Cannot decode progress");
  expect(progress).not.toHaveBeenCalled();
});
