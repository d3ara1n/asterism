import { McpToolExchange, type Json, type TransformerDirectory } from "@asterism-app/sdk/contracts";
import type { McpCallResult, McpProgress } from "@asterism-app/sdk/runtime";
import { openExchange } from "../transformers.ts";
import { synchronous } from "../synchronous.ts";

export async function callMcpExchange(directory: TransformerDirectory, target: { serverId: string; toolName: string }, args: Record<string, Json>,
  signal: AbortSignal, progress: (value: McpProgress) => void,
  call: (args: Record<string, Json>, signal: AbortSignal, progress: (value: McpProgress) => void) => Promise<McpCallResult>) {
  const chain = directory.capture(McpToolExchange);
  if (!chain.length) return call(args, signal, progress);
  const failure = new AbortController();
  const scope = AbortSignal.any([signal, failure.signal]);
  const context = Object.freeze({ serverId: target.serverId, toolName: target.toolName, signal: scope });
  const { outbound, returning } = await openExchange(chain, context, args);
  let result: McpCallResult;
  try {
    result = await call(outbound, scope, value => {
      if (scope.aborted) return;
      // Progress arrives as an independent notification. Abort the outstanding call and surface the
      // original transformation error even if the transport discards callback exceptions.
      try { for (const stage of returning) value = synchronous(() => stage.progress(value)); }
      catch (error) { failure.abort(error); return; }
      progress(value);
    });
  } finally { failure.signal.throwIfAborted(); }
  for (const stage of returning) result = synchronous(() => stage.inbound(result));
  return result;
}
