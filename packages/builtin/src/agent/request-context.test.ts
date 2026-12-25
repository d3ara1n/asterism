import { describe, expect, it } from "vitest";
import { AgentRequestContext } from "@asterism-app/builtin-api/contracts";
import { agentRequestContext } from "./request-context.ts";

describe("Agent request context extensions", () => {
  // Saves section character counts as Unicode code points and actual declared names, without persisting prompt bodies or tool schemas.
  it("Saves source and code-point measurements while domain extensions omit original body text", () => {
    const extension = agentRequestContext({ skillCount: 2, blocks: [
        { id: "s", source: { id: "s", plugin: "core" }, kind: "system", from: "core", text: "环境😀" },
        { id: "a", source: { id: "a", plugin: "builtin" }, kind: "agent", role: "worker", text: "role" },
        { id: "c", source: { id: "c", plugin: null }, kind: "context", file: "/work/AGENTS.md", text: "中文" },
        { id: "k", source: { id: "k", plugin: "asterism.builtin" }, kind: "system", from: "asterism.builtin/skills", text: "catalog" },
      ] }, { system: { blocks: [] },
      tools: [{ kind: "structured", name: "resource_list", description: "List resources.😀", parameters: { type: "object" } }],
    }, "checkpoint");
    expect(extension).toEqual({ contract: { id: AgentRequestContext.id }, data: {
      checkpointId: "checkpoint",
      system: [
        { kind: "tools", characters: 110 },
        { kind: "system", from: "core", characters: 3 },
        { kind: "agent", role: "worker", characters: 4 },
        { kind: "context", file: "/work/AGENTS.md", characters: 2 },
        { kind: "skills", from: "asterism.builtin/skills", characters: 7, count: 2 },
      ],
      tools: ["resource_list"],
    } });
  });

  it("does not charge an empty tool list for JSON brackets", () => {
    const extension = agentRequestContext({ blocks: [], skillCount: 0 }, { system: { blocks: [] }, tools: [] }, null);
    expect(extension.data).toMatchObject({ system: [{ kind: "tools", characters: 0 }] });
  });
});
