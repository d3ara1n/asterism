import type { Json } from "@asterism-app/sdk/contracts";
import type { PluginStorageDeclaration } from "@asterism-app/sdk/runtime";

export const checkpointStorage = {
  kind: "records", id: "agent-checkpoints", contracts: ["asterism.builtin/agent.context-summary"], version: 2,
  migrations: {
    1(_contract: string, data: Json): Json {
      if (!data || typeof data !== "object" || Array.isArray(data) || typeof data.summary !== "string" || Object.hasOwn(data, "content"))
        return data;
      const { summary, ...rest } = data;
      return { ...rest, content: { kind: "summary", text: summary } };
    },
  },
} satisfies PluginStorageDeclaration;
