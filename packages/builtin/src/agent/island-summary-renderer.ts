import { Agent, AgentTurnEnded } from "@asterism-app/builtin-api/contracts";
import type { RendererModule } from "@asterism-app/sdk/renderer";
import { SummarizeIslandReply } from "./data.ts";

/** Only the enabled island listens, including while another resource is selected. */
export const islandSummaryRenderer: RendererModule = {
  resources: [], cards: [], tools: [],
  async prepareIsland({ events, calls, signal }) {
    await events.subscribe(AgentTurnEnded, { source: { resourceKind: Agent.kind }, signal }, ({ source, data }) => {
      const object = source?.resource, nodeId = data.position.nodeId;
      if (!object || !nodeId || !data.settled || data.reason !== "completed") return;
      // Let other Agents settle independently of this request's latency or failure.
      void calls.invoke(SummarizeIslandReply, { nodeId }, { object, signal }).catch(error => {
        if (!signal.aborted) console.error("Dynamic Island summary failed.", error);
      });
    }).ready;
  },
};
