import { describe, expect, it } from "vitest";
import { reference, type ModelLiveBlock } from "@asterism-app/sdk/contracts";
import type { TimelineItem } from "./timeline";

import { DirectoryList, DirectoryWrite } from "../../filesystem/contract";
import filesystem from "../../filesystem/renderer";
import { ViewRegistry } from "../../../../../src/renderer/modules/registry";
import type { ToolRenderProps, ToolInputRenderProps } from "@asterism-app/sdk/renderer";
import { toolCallState } from "./tool-state";
import { resolveToolView, toolPreparation } from "../../../../../src/renderer/features/conversation/tool-views";

const args = { resource_id: "directory", tool: "list", target: { path: "src" }, args: {} };
const invocation = { implementation: reference(DirectoryList), resource: { id: "directory", kind: "asterism.builtin/directory", title: "Saved title" }, startedAt: 100 };
const live: Extract<ModelLiveBlock, { kind: "toolcall" }> = {
  id: "r:0", responseId: "r", ordinal: 0, kind: "toolcall", name: "resource_call", draft: { kind: "structured", text: "" }, input: null,
  state: "input", invocation: null, result: null,
};
const data = { path: "src", entries: [{ name: "main.ts", type: "file" as const }], truncated: false };

describe("Tool call display projection", () => {
  it("hides script-only details without suppressing child calls or live input previews", () => {
    const registry = new ViewRegistry([]);
    const props = { name: "resource_script", invocation: {}, kind: "freeform" as const, text: "--\nreturn 0", showCallDetails: false };
    const data = { calls: [], logs: ["progress"], value: 0 };
    const result = { kind: "succeeded" as const, data };
    expect(resolveToolView({ ...props, phase: "settled", result }, registry)).toMatchObject({ body: null, details: false });
    const visible = resolveToolView({ ...props, showCallDetails: true, phase: "settled", result }, registry);
    expect(visible.details).toBe(false);
    expect(visible.body).toBeTruthy();
    const running = { kind: "running" as const, data };
    expect(resolveToolView({ ...props, phase: "executing", result: running }, registry).streaming).toBe(false);
    expect(resolveToolView({ ...props, phase: "executing", result: { ...running, data: { ...data,
      calls: [{ id: "s/1", name: "read", kind: "running" }] } } }, registry).streaming).toBe(true);
    expect(resolveToolView({ ...props, phase: "input", result: null }, registry).streaming).toBe(true);
  });

  it.each(["__proto__", "toString"])("Unknown top-level entry %s uses the default view during both input filling and finalization", name => {
    const props: ToolRenderProps = { phase: "settled", name, args: {}, target: null, invocation: {},
      result: { kind: "rejected", data: null, error: { code: "operation_unavailable", message: "Unavailable." } } };
    const view = resolveToolView(props, new ViewRegistry([]));
    expect(view.props).toBe(props);
    expect(view.header).toBeUndefined();
    expect(view.body).toBeUndefined();
    expect(toolPreparation(name).length).toBeGreaterThan(0);
  });

  it("Preserves partial input arguments and distinguishes waiting from execution through phase and output", () => {
    const state = toolCallState({ ...live, draft: { kind: "structured", text: '{"tool":"list",' } });
    expect(state).toMatchObject({ phase: "input", props: { phase: "input", args: null, result: null } });
    expect(resolveToolView(state.props, new ViewRegistry([])).props).toMatchObject({ name: "list" });
    expect(toolCallState({ ...live, state: "ready", draft: null, input: { kind: "structured", value: args }, invocation })).toMatchObject({ phase: "ready", props: { result: null } });
    expect(toolCallState({ ...live, state: "executing", draft: null, input: { kind: "structured", value: args }, invocation, result: { kind: "running", data } })).toMatchObject({
      phase: "executing", props: { result: { kind: "running", data }, invocation },
    });
  });

  it("resource_call normalizes the internal tool name, target, arguments and result", () => {
    const registry = new ViewRegistry([filesystem]);
    const state = toolCallState({ ...live, state: "executing", draft: null, input: { kind: "structured", value: args }, invocation, result: { kind: "running", data } });
    const view = resolveToolView(state.props, registry);
    expect(view.props).toMatchObject({ name: "list", target: { path: "src" }, args: {}, result: { kind: "running", data } });
  });

  it("keeps the registered label and icon when a forwarded Directory call has invalid arguments", () => {
    const registry = new ViewRegistry([filesystem]);
    const props: ToolRenderProps = { phase: "settled", name: "resource_call", target: null, invocation,
      args: { ...args, target: { path: 123 } },
      result: { kind: "rejected", data: null, error: { code: "invalid_arguments", message: "Invalid path" } } };
    const view = resolveToolView(props, registry);
    expect(view.label).toBe(registry.toolLabel(DirectoryList.id));
    expect(view.icon).toBe(registry.toolIcon(DirectoryList.id));
    expect(view.header).toBeUndefined();
  });

  it("Preserves cancelled results, saved resource identity and incomplete history state", () => {
    const node: Extract<TimelineItem, { kind: "toolcall"; createdAt: string }> = {
      id: "saved", createdAt: "2026-10-01", kind: "toolcall",
      responseId: "r", ordinal: 0, complete: true,
      callId: "c", name: "resource_call", draft: null, input: { kind: "structured", value: args },
      outcome: { ...invocation, finishedAt: 300, kind: "cancelled", data, model: [{ kind: "text", text: "Stopped" }], message: "Stopped." },
    };
    const state = toolCallState(node);
    expect(state).toMatchObject({ phase: "settled", props: { invocation, result: { kind: "cancelled", data } } });
    expect(toolCallState({ ...node, complete: false, outcome: null, invocation })).toMatchObject({
      phase: "incomplete", props: { phase: "input", args, invocation, result: null },
    });
    expect(toolCallState({ ...node, outcome: {
      ...invocation, kind: "succeeded", data, model: [{ kind: "text", text: "Model output." }],
      reports: [{ contract: { id: "test.report" }, data: "History only." }],
    } }).props.result).toEqual({ kind: "succeeded", data });
  });

  it("forwards a freeform draft as exact text, even when it resembles JSON", () => {
    const text = '  {"value":"literal"}\n';
    const state = toolCallState({ ...live, name: "example_text", draft: { kind: "freeform", text } });
    expect(resolveToolView(state.props, new ViewRegistry([])).props).toMatchObject({ kind: "freeform", text });
    const ready = toolCallState({ ...live, name: "example_text", state: "ready", input: { kind: "freeform", text }, draft: null });
    expect(resolveToolView(ready.props, new ViewRegistry([])).props).toMatchObject({ kind: "freeform", text });
  });

  it("strips only the resource selection line from a freeform call preview and preserves its identity", () => {
    const text = '  {"literal":true}\r\n';
    const state = toolCallState({ ...live, name: "resource_call_text", invocation,
      draft: { kind: "freeform", text: `directory annotate\r\n${text}` } });
    expect(resolveToolView(state.props, new ViewRegistry([])).props).toEqual({
      phase: "input", name: "annotate", kind: "freeform", text, invocation, result: null,
    });
  });

  it("Normalizes partial write targets and arguments across input and subsequent phases", () => {
    const registry = new ViewRegistry([filesystem]);
    const props: ToolInputRenderProps = { phase: "input", name: "resource_call", target: null, result: null,
      invocation: { ...invocation, implementation: reference(DirectoryWrite) },
      args: { resource_id: "directory", tool: "write", target: { path: "src/comp" }, args: { content: "hello\nwor" } } };
    const view = resolveToolView(props, registry);
    expect(view.props).toMatchObject({ target: { path: "src/comp" }, args: { content: "hello\nwor" } });
    for (const phase of ["ready", "executing", "settled"] as const) {
      const next = resolveToolView(phase === "settled"
        ? { ...props, phase, result: { kind: "succeeded", data: null } }
        : { ...props, phase }, registry);
      expect(next.props).toMatchObject({ target: { path: "src/comp" }, args: { content: "hello\nwor" } });
    }
    expect(resolveToolView({ ...props, invocation: {} }, registry).body).toBeUndefined();
  });

});
