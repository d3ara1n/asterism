import { migrateAgentMeasurements } from "./request-measurements.ts";
import type { Json } from "@asterism-app/sdk/contracts";
import type { PluginStorageDeclaration } from "@asterism-app/sdk/runtime";

export const checkpointStorage = {
  kind: "records", id: "agent-checkpoints", contracts: ["asterism.builtin/agent.context-checkpoint"], version: 5,
  migrations: {
    1(_contract: string, data: Json): Json {
      if (!data || typeof data !== "object" || Array.isArray(data) || typeof data.summary !== "string" || Object.hasOwn(data, "content"))
        return data;
      const { summary, ...rest } = data;
      return { ...rest, content: { kind: "summary", text: summary } };
    },
    2: { rename: { from: "asterism.builtin/agent.context-summary", to: "asterism.builtin/agent.context-checkpoint" } },
    3(contract, data, context) {
      const record = migrateAgentMeasurements(contract, data);
      if (!record || typeof record !== "object" || Array.isArray(record) || typeof record.keptFrom !== "string")
        return record;
      const { keptFrom, ...rest } = record;
      const compactedThrough = context.parentId(keptFrom);
      if (compactedThrough === null) throw new Error("A checkpoint must replace a nonempty history prefix.");
      return { ...rest, compactedThrough };
    },
    4(_contract: string, data: Json): Json {
      if (!data || typeof data !== "object" || Array.isArray(data)) return data;
      const { content } = data;
      if (!content || typeof content !== "object" || Array.isArray(content)
        || content.kind !== "native" || content.protocol !== "openai-responses") return data;
      const { payload } = content;
      if (!payload || typeof payload !== "object" || Array.isArray(payload)
        || typeof payload.itemId !== "string" || typeof payload.encryptedContent !== "string")
        throw new Error("Invalid Responses checkpoint payload.");
      const item = { type: "compaction", id: payload.itemId, encrypted_content: payload.encryptedContent };
      return { ...data, content: { ...content, payload: { output: [item] } } };
    },
  },
} satisfies PluginStorageDeclaration;

export const pruningStorage = {
  kind: "records", id: "agent-pruning", contracts: ["asterism.builtin/agent.context-pruning"], version: 3,
  migrations: {
    1: { rename: { from: "asterism.builtin/agent.context-shake", to: "asterism.builtin/agent.context-pruning" } },
    2: migrateAgentMeasurements,
  },
} satisfies PluginStorageDeclaration;
