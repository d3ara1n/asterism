import { describe, expect, it, vi } from "vitest";
import { AiSdkAdapter } from "./ai-sdk.ts";
import { modelRequestHeaders } from "./request-identity.ts";
import { modelCompatibilitySchema } from "../shared/model-compatibility.ts";
import type { ModelInput } from "./contract.ts";

describe("Model request identity", () => {
  // The SDK public interface imposes no Asterism identity and does not automatically send session headers based on domain.
  it("generates no identity headers without declared identity or compatibility packages", () => {
    expect([...modelRequestHeaders({ provider: { compatibility: [] }, model: { compatibility: [] } })]).toEqual([]);
  });

  // HTTP headers forbid control characters; configuration saves and runtime reject before reading credentials or sending requests.
  it("rejects empty UAs, invalid affinity headers, and unencodable request identities", () => {
    for (const userAgent of ["", "Agent\r\nX-Test: value", "客户端"]) {
      expect(modelCompatibilitySchema.safeParse([{ id: "customUserAgent", value: { userAgent } }]).success).toBe(false);
    }
    for (const header of ["", "X Bad Header", "X-Test\r\nEvil: 1", "请求头", "Authorization", "x-api-key", "User-Agent", "Content-Type"]) {
      expect(modelCompatibilitySchema.safeParse([{ id: "affinityHeader", value: { header } }]).success).toBe(false);
    }
    expect(modelCompatibilitySchema.safeParse([{ id: "affinityHeader", value: { header: "x-opencode-session" } }]).success).toBe(true);
    const credential = vi.fn(async () => ({ kind: "api_key" as const, key: "unused" }));
    const adapter = new AiSdkAdapter(credential);
    const input: ModelInput = {
      settings: {
        provider: { id: "test", name: "Test", protocol: "openai-responses", baseUrl: "https://example.invalid/v1",
          auth: "api_key", enabled: true, transport: "http", compaction: "summary", compatibility: [] },
        model: { providerId: "test", modelId: "test", name: "Test", enabled: true, contextWindow: null, cost: null,
          capabilities: { reasoning: false, thinkingLevels: [], tools: false }, compatibility: [],
          generation: { temperature: null, topP: null, maxOutputTokens: null } },
        thinking: null,
      },
      system: { blocks: [] }, messages: [], tools: [],
      userAgent: "Agent/1.0", sessionId: "session", conversationId: "bad\nconv",
    };
    expect(() => adapter.prepare(input)).toThrow("Conversation ID");
    input.conversationId = "conv-1";
    input.userAgent = "";
    expect(() => adapter.prepare(input)).toThrow("User-Agent");
    expect(credential).not.toHaveBeenCalled();

    // sessionId alone does not populate affinityHeader; omitting conversationId produces an ephemeral ID per call.
    const first = modelRequestHeaders({
      provider: { compatibility: [{ id: "affinityHeader", value: { header: "x-opencode-session" } }] },
      model: { compatibility: [] },
    }, { sessionId: "workspace-session" });
    const second = modelRequestHeaders({
      provider: { compatibility: [{ id: "affinityHeader", value: { header: "x-opencode-session" } }] },
      model: { compatibility: [] },
    }, { sessionId: "workspace-session" });
    expect(first.get("x-opencode-session")).toBeTruthy();
    expect(first.get("x-opencode-session")).not.toBe("workspace-session");
    expect(first.get("x-opencode-session")).not.toBe(second.get("x-opencode-session"));
  });
});
