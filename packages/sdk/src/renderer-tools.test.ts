import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { defineData } from "./presentation.ts";
import { toolRenderer, type ToolRenderProps } from "./renderer-tools.ts";

const contract = {
  ...defineData("example.preview", z.object({ text: z.string().trim() })),
  tool: { argsSchema: z.object({ content: z.string() }) },
};
const input: ToolRenderProps = { phase: "input", name: "preview", target: null, args: {}, invocation: {}, result: null };

describe("Tool streaming preview declarations", () => {
  // Published values are encoded; the disclosure calculation receives decoded domain data.
  it("decodes codec progress for typed disclosure without accepting decoded data as wire input", () => {
    const data = defineData("example.preview/codec", z.codec(z.string(), z.number(), { decode: Number, encode: String }));
    const streaming = vi.fn(({ result }: { result: { data: number | null } | null }) => (result?.data ?? 0) >= 4);
    const renderer = toolRenderer(data, { execution: { bodyRenderer: () => null, streaming } });
    expect(renderer.resolve({ ...input, phase: "executing", result: { kind: "running", data: "4" } })?.streaming).toBe(true);
    expect(streaming.mock.lastCall?.[0].result?.data).toBe(4);
    streaming.mockClear();
    expect(renderer.resolve({ ...input, phase: "executing", result: { kind: "running", data: 4 } })).toBeNull();
    expect(streaming).not.toHaveBeenCalled();
  });
  // Input streaming precedes complete arguments, so declarations must accept partial JSON; a body component alone cannot substitute for an explicit plugin declaration.
  it("plugins decide whether partial input is previewable, while undeclared bodies retain ordinary views", () => {
    const bodyRenderer = vi.fn(() => null);
    const renderer = toolRenderer(contract, { input: { bodyRenderer, streaming: ({ args }) =>
      args !== null && typeof args === "object" && !Array.isArray(args) && typeof args.content === "string" && args.content.length > 0 } });
    expect(renderer.resolve(input)?.streaming).toBe(false);
    expect(renderer.resolve({ ...input, args: { content: "partial" } })?.streaming).toBe(true);
    expect(toolRenderer(contract, { input: { bodyRenderer } }).resolve({ ...input, args: { content: "partial" } })?.streaming).toBe(false);
    expect(bodyRenderer).not.toHaveBeenCalled();
  });

  it("keeps freeform text out of argument validation while decoding result data", () => {
    const freeform = { ...contract, tool: { kind: "freeform" as const } };
    const raw = ' \r\n{"value": 1}\n';
    const preview = { kind: "freeform" as const, phase: "input" as const, text: raw, name: "review", result: null, invocation: {} };
    const rendered = vi.fn();
    const renderer = toolRenderer(freeform, {
      input: { bodyRenderer: () => null, streaming: ({ text }) => text === raw },
      execution: { bodyRenderer: () => null, streaming: props => {
        rendered(props.text, props.result?.data?.text);
        return true;
      } },
    });
    expect(renderer.resolve(input)).toBeNull();
    expect(toolRenderer(contract, { input: { bodyRenderer: () => null } }).resolve(preview)).toBeNull();
    expect(renderer.resolve(preview)?.streaming).toBe(true);
    const running = { ...preview, phase: "executing" as const, result: { kind: "running" as const, data: { text: " result " } } };
    expect(renderer.resolve(running)?.streaming).toBe(true);
    expect(rendered).toHaveBeenCalledWith(raw, "result");
    expect(renderer.resolve({ ...running, result: { ...running.result, data: { text: 7 } } })).toBeNull();
  });

  // Declarations must use the same decoded data as the body; otherwise whitespace or invalid types in raw payloads may cause premature expansion or exceptions.
  it("execution declarations consume decoded results, and invalid payloads do not reach declarations", () => {
    const streaming = vi.fn(({ result }: { result: { data: { text: string } | null } | null }) => !!result?.data?.text);
    const renderer = toolRenderer(contract, { execution: { bodyRenderer: () => null, streaming } });
    const executing: ToolRenderProps = { ...input, phase: "executing", args: { content: "" },
      result: { kind: "running", data: { text: "   " } } };
    expect(renderer.resolve(executing)?.streaming).toBe(false);
    expect(renderer.resolve({ ...executing, result: { kind: "running", data: { text: " report " } } })?.streaming).toBe(true);
    expect(streaming.mock.lastCall?.[0].result?.data?.text).toBe("report");
    streaming.mockClear();
    expect(renderer.resolve({ ...executing, result: { kind: "running", data: { text: 7 } } })).toBeNull();
    expect(streaming).not.toHaveBeenCalled();
  });

  it("checks attention only during execution and streaming only for previewable bodies", () => {
    const streaming = vi.fn(() => true);
    const attention = vi.fn(() => true);
    const shared = { bodyRenderer: () => null, streaming, attention };
    const renderer = toolRenderer(contract, { execution: shared, result: shared });
    expect(renderer.resolve({ ...input, phase: "ready", args: { content: "" } })).toMatchObject({ streaming: false, attention: false });
    expect(renderer.resolve({ ...input, phase: "settled", args: { content: "" },
      result: { kind: "succeeded", data: { text: "saved" } } })).toMatchObject({ streaming: false, attention: false });
    expect(toolRenderer(contract, { input: { streaming } }).resolve(input)?.streaming).toBe(false);
    expect(streaming).not.toHaveBeenCalled();
    expect(attention).not.toHaveBeenCalled();
    expect(renderer.resolve({ ...input, phase: "executing", args: { content: "" } })?.attention).toBe(true);
  });

  it("allows island-only actions to follow a notice or wait for explicit readiness", () => {
    const executing = { ...input, phase: "executing" as const, args: { content: "" } };
    const islandRenderer = () => null;
    const notice = toolRenderer(contract, { execution: { islandRenderer } }).resolve(executing);
    expect(notice?.attention).toBeUndefined();
    expect(notice?.island).toBeDefined();
    const renderer = toolRenderer(contract, { execution: {
      bodyRenderer: null, islandRenderer, attention: ({ result }) => !!result?.data?.text,
    } });
    expect(renderer.resolve(executing)).toMatchObject({ attention: false, island: undefined });
    expect(renderer.resolve({ ...executing, result: { kind: "running", data: { text: "ready" } } }))
      .toMatchObject({ attention: true, island: expect.anything(), body: null });
  });
});
