import { PluginApiError, type ContentReader, type PluginContext, type ResourceRef } from "@asterism-app/sdk/runtime";
import {
  Agent, AgentTurnEnded, CancelAgent, SubmitAgentInput, decodeExecution,
  type AgentInputPart, type AgentTurnEndReason,
} from "./contracts.ts";

export interface RunAgentTurnOptions {
  readonly sessionId: string;
  readonly agentId: string;
  readonly submissionId: string;
  readonly parts: readonly AgentInputPart[];
  /** Execution intent for user interaction during this turn; defaults to true when omitted. */
  readonly interactive?: boolean;
  readonly signal?: AbortSignal;
  readonly content?: ContentReader;
}

export interface RunAgentTurnResult {
  readonly reason: AgentTurnEndReason;
  readonly position: string | null;
  /** Non-phantom assistant text produced during this turn (records strictly after the pre-submission cursor). */
  readonly text: string | null;
}

/**
 * Submit one input to a built-in Agent, wait for its turn to settle, cancel cleanly on abort,
 * and return the settled outcome and text produced by this turn.
 */
export async function runAgentTurn(
  plugin: PluginContext,
  options: RunAgentTurnOptions,
): Promise<RunAgentTurnResult> {
  const { sessionId, agentId, submissionId, parts, interactive, signal, content } = options;
  const agentRef: ResourceRef = { sessionId, id: agentId, kind: Agent.kind };
  const session = plugin.session(sessionId);
  const beforeNodeId = session.snapshot().position.nodeId;

  let resolveEnd!: (value: { reason: AgentTurnEndReason; position: string | null }) => void;
  const end = new Promise<{ reason: AgentTurnEndReason; position: string | null }>(resolve => { resolveEnd = resolve; });
  const subscription = plugin.ipc.events.subscribe(
    AgentTurnEnded,
    { source: { sessionId, resourceId: agentId }, signal },
    ({ data }) => {
      if (data.settled) resolveEnd({ reason: data.reason, position: data.position.nodeId });
    },
  );
  const onAbort = () => {
    void session.invoke(CancelAgent, agentRef, {}).catch(() => {});
  };
  signal?.addEventListener("abort", onAbort, { once: true });

  let outcome: { reason: AgentTurnEndReason; position: string | null };
  try {
    await subscription.ready;
    signal?.throwIfAborted();
    await session.invoke(SubmitAgentInput, agentRef, {
      submissionId,
      parts: [...parts],
      mode: "follow",
      sender: { kind: "user" },
      ...(interactive === undefined ? {} : { interactive }),
    }, { signal, content });
    outcome = await Promise.race([
      end,
      subscription.closed.then(async () => {
        await session.invoke(CancelAgent, agentRef, {}).catch(() => {});
        if (signal?.aborted) {
          return { reason: "cancelled" as const, position: session.snapshot().position.nodeId };
        }
        throw new PluginApiError("unavailable", "Execution stopped before the Agent turn settled.");
      }),
    ]);
  } finally {
    signal?.removeEventListener("abort", onAbort);
    subscription.close();
  }

  const records = session.snapshot().records.all({ scope: "timeline" });
  const startIndex = beforeNodeId ? records.findIndex(record => record.id === beforeNodeId) + 1 : 0;
  const endIndex = outcome.position ? records.findIndex(record => record.id === outcome.position) : records.length - 1;
  const slice = endIndex >= startIndex ? records.slice(Math.max(0, startIndex), endIndex + 1) : [];
  const texts: string[] = [];
  for (const record of slice) {
    if (record.source?.resource?.id !== agentId) continue;
    const decoded = decodeExecution(record);
    if (decoded?.status === "known" && decoded.data.block.kind === "text" && !decoded.data.block.phantom) {
      texts.push(decoded.data.block.text);
    }
  }
  return {
    reason: outcome.reason,
    position: outcome.position,
    text: texts.length ? texts.join("\n\n") : null,
  };
}
