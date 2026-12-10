import { describe, expect, it } from "vitest";
import { z } from "zod";
import { defineData, defineImplementation, defineResource, defineTool } from "@asterism-app/sdk/contracts";
import { ResourceRegistry } from "../resources/registry.ts";
import { ToolRegistry } from "../tools/registry.ts";
import { implement, toolCaller } from "../tools/testing.ts";
import { AgentCapabilities } from "./capabilities.ts";

const resource = { id: "sample", kind: "test/sample", title: "Sample", data: {} };
const contract = defineImplementation({
  ...defineData("test/sample.read", z.codec(
    z.strictObject({ stored: z.string() }),
    z.strictObject({ answer: z.string() }),
    { decode: value => ({ answer: value.stored }), encode: value => ({ stored: value.answer }) },
  ).describe("The sampled value.")),
  resource: defineResource(resource.kind, z.strictObject({})),
  tool: defineTool({
    id: "test/tools.read", name: "read", description: "Read a sampled value.",
    guidelines: ["Select an item."],
    argsSchema: z.strictObject({}).describe("No arguments."),
  }),
  targetSchema: z.strictObject({ item: z.string() }).describe("The selected item."),
  effect: "read", execution: "parallel",
});
const implementation = implement(contract, { async call() { return { kind: "succeeded", data: { answer: "sample" } }; } });
const capabilities = new AgentCapabilities(new ResourceRegistry([]), new ToolRegistry([implementation]), [resource], () => true, toolCaller);

describe("Resource inspection views", () => {
  it("projects direct-call definitions in default view without result schemas", () => {
    const [tool] = capabilities.describe(resource.id, "default");
    expect(tool).toMatchObject({
      name: "read",
      description: "Read a sampled value.",
      guidelines: ["Select an item."],
      args: { type: "object" },
      target: { type: "object", properties: { item: { type: "string" } } },
    });
    expect(tool).not.toHaveProperty("result");
  });

  it("omits tool definitions in state view", () => {
    expect(capabilities.describe(resource.id, "state")).toEqual([]);
  });

  it("describes the encoded result data rather than the plugin's decoded values in schema view", () => {
    const [tool] = capabilities.describe(resource.id, "schema");
    expect(tool).toMatchObject({
      result: { type: "object", properties: { stored: { type: "string" } }, required: ["stored"] },
    });
    expect(tool).not.toHaveProperty("description");
    expect(tool).not.toHaveProperty("guidelines");
    expect(tool).not.toHaveProperty("result.properties.answer");
  });

  it("omits state, links, and live resource inspection in schema view, and omits tools in state view", async () => {
    let inspected = 0;
    const resources = new ResourceRegistry([{
      kind: resource.kind,
      project: () => ({ contract: { id: "test/sample.view", version: 1 }, data: {} }),
      inspect: async () => { inspected += 1; return { live: true }; },
    }]);
    const cap = new AgentCapabilities(resources, new ToolRegistry([implementation]), [resource], () => true, toolCaller, true, () => true,
      () => [{ resourceId: resource.id, receiverId: toolCaller.ref.id }]);
    const schema = await cap.inspect(resource.id, "schema");
    expect(inspected).toBe(0);
    expect(schema).toMatchObject({ kind: "succeeded", data: { resource_id: resource.id, tools: [{ name: "read" }] } });
    if (schema.kind === "succeeded") {
      expect(schema.data).not.toHaveProperty("state");
      expect(schema.data).not.toHaveProperty("links");
    }
    const state = await cap.inspect(resource.id, "state");
    expect(inspected).toBe(1);
    expect(state).toMatchObject({ kind: "succeeded", data: { resource_id: resource.id, state: { live: true }, links: { incoming: [], outgoing: ["self"] } } });
    if (state.kind === "succeeded") expect(state.data).not.toHaveProperty("tools");
  });
});
