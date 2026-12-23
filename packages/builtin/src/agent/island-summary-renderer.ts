import { Agent } from "@asterism-app/builtin-api/contracts";
import { ResourceNoticeRaised } from "@asterism-app/sdk/contracts";
import type { RendererModule } from "@asterism-app/sdk/renderer";
import { SummarizeIslandNotice } from "./data.ts";

/** Only the enabled island listens, including while another resource is selected. */
export const islandSummaryRenderer: RendererModule = {
  resources: [], cards: [], tools: [],
  async prepareIsland({ events, calls, signal }) {
    await events.subscribe(ResourceNoticeRaised, { source: { resourceKind: Agent.kind }, signal }, ({ source }) => {
      const object = source?.resource;
      if (!object) return;
      void calls.invoke(SummarizeIslandNotice, {}, { object, signal }).catch(error => {
        if (!signal.aborted) console.error("Dynamic Island summary failed.", error);
      });
    }).ready;
  },
};
