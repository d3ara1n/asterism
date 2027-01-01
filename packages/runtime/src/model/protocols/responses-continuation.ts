import { isDeepStrictEqual } from "node:util";
import { ModelFailure } from "../contract.ts";
import type { Body } from "../request-encoding.ts";

export interface ResponsesPrefix {
  id: string;
  checkpointLength: number;
  options: Body;
  input: unknown[];
  output: unknown[];
}

function object(value: unknown): value is Body {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** Compare a response item with its stateless replay, not with a record ID or a domain message.
 * Unknown output shapes and omitted items cannot stand in for the local history. */
function matchesOutput(output: unknown, replay: unknown): boolean {
  if (!object(output) || !object(replay)) return false;
  switch (output.type) {
    case "message": {
      if (output.role !== "assistant" || !Array.isArray(output.content) || !output.content.length
        || !output.content.every(part => object(part) && part.type === "output_text" && typeof part.text === "string")) return false;
      return (replay.type === undefined || replay.type === "message") && replay.role === "assistant"
        && (replay.id === undefined || replay.id === output.id)
        && replay.content === output.content.map(part => part.text).join("") && (output.phase ?? null) === (replay.phase ?? null);
    }
    case "reasoning":
      // Only encrypted reasoning proves the same private continuation is being replayed.
      return replay.type === "reasoning" && typeof output.encrypted_content === "string"
        && output.encrypted_content === replay.encrypted_content && output.id === replay.id
        && Array.isArray(output.summary) && output.summary.every(part => object(part) && part.type === "summary_text" && typeof part.text === "string")
        && isDeepStrictEqual(replay.summary, output.summary.length
          ? [{ type: "summary_text", text: output.summary.map(part => part.text).join("\n\n") }] : []);
    case "function_call":
    case "custom_tool_call": {
      if (replay.type !== output.type || output.call_id !== replay.call_id || output.name !== replay.name
        || output.namespace !== replay.namespace || (replay.id !== undefined && output.id !== replay.id)) return false;
      if (output.type === "custom_tool_call") return typeof output.input === "string" && output.input === replay.input;
      if (typeof output.arguments !== "string" || typeof replay.arguments !== "string") return false;
      try { return isDeepStrictEqual(JSON.parse(output.arguments), JSON.parse(replay.arguments)); }
      catch { return false; }
    }
    default: return false;
  }
}

/** Always start with the final, complete wire projection, including compatibility transforms. */
export function responsesCreate(body: Body, previous?: ResponsesPrefix, checkpointLength = 0) {
  const { input, stream: _stream, stream_options: _streamOptions, ...options } = body;
  if (!Array.isArray(input) || options.store !== false || "type" in options || "stream_id" in options
    || "generate" in options || "background" in options)
    throw new ModelFailure("protocol_encoding", "The request cannot be encoded as a Responses WebSocket event.");
  const offset = previous ? previous.input.length + previous.output.length : 0;
  // A new compacted window starts a chain even when it retains the entire old wire prefix.
  const incremental = previous && previous.checkpointLength === checkpointLength && input.length > offset && isDeepStrictEqual(previous.options, options)
    && previous.input.every((item, i) => isDeepStrictEqual(item, input[i]))
    && previous.output.every((item, i) => matchesOutput(item, input[previous.input.length + i]));
  const event = { type: "response.create", ...options, ...(incremental
    ? { previous_response_id: previous.id, input: input.slice(offset) }
    : { input }) };
  return {
    event,
    prefix(response: unknown): ResponsesPrefix | undefined {
      if (!object(response) || typeof response.id !== "string" || !response.id
        || !Array.isArray(response.output) || !response.output.length) return;
      return { id: response.id, checkpointLength, options, input, output: response.output };
    },
  };
}
