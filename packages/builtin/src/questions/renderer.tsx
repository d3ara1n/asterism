import type { RendererModule, RendererPrepareContext } from "@asterism-app/sdk/renderer";
import { QuestionsChanged } from "./contract";
import { questionDrafts } from "./drafts";
import { questionToolRenderer } from "./tool-view";

async function trackDrafts({ signal, events }: RendererPrepareContext) {
  const subscription = events.subscribe(QuestionsChanged, { delivery: "latest", signal }, ({ data }) => {
    questionDrafts.reconcile(data.sessionId, data.agentId, data.pending.map(item => item.id));
  });
  signal.addEventListener("abort", () => questionDrafts.clear(), { once: true });
  await subscription.ready;
}

export default {
  resources: [], cards: [], tools: [questionToolRenderer],
  prepare: trackDrafts,
  prepareIsland: trackDrafts,
} satisfies RendererModule;
