import { z } from "zod";
import type { Json, ToolCallInput, Usage } from "@asterism-app/sdk/contracts";
import { ModelFailure, type ToolDeclaration } from "../contract.ts";
import type { Body } from "../request-encoding.ts";
import type { StreamSink } from "./contract.ts";

export function invalidResponse(message: string): never {
  throw new ModelFailure("response_parsing", "Model response parsing failed.", { message }, "model");
}

export function record(value: unknown): Body {
  if (value === null || typeof value !== "object" || Array.isArray(value)) invalidResponse("Expected a response object.");
  return value as Body;
}

export function tokenCount(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export function usage(input: number | null, output: number | null, details: Partial<Pick<Usage, "reasoning" | "cacheRead" | "cacheWrite">> = {}): Usage {
  return { input, output, total: input === null || output === null ? null : input + output,
    reasoning: null, cacheRead: null, cacheWrite: null, ...details };
}

const envelope = z.strictObject({ input: z.string() });
export const freeformSchema = z.toJSONSchema(envelope, { target: "draft-7" });
export function functionInput(input: ToolCallInput) {
  return input.kind === "structured" ? input.value : { input: input.text };
}

export type ToolEncoding = "structured" | "native-text" | "text-envelope";
export function functionEncoding(tools: readonly ToolDeclaration[], name: string): ToolEncoding {
  return tools.some(tool => tool.name === name && tool.kind === "freeform") ? "text-envelope" : "structured";
}

/** A partial JSON envelope is not a user-visible freeform draft. Only completed inputs reach execution. */
export class ToolStream {
  private readonly partId: string;
  private draft?: string;
  constructor(private readonly sink: StreamSink, callId: string, name: string, private readonly encoding: ToolEncoding) {
    this.partId = `tool:${callId}`;
    sink.emit({ type: "part.start", part: { id: this.partId, kind: "toolcall", callId, name,
      inputKind: encoding === "structured" ? "structured" : "freeform" } });
  }
  delta(text: string) {
    this.sink.sample("toolcall", text);
    this.draft = (this.draft ?? "") + text;
    if (text && this.encoding !== "text-envelope") this.sink.emit({ type: "part.delta", partId: this.partId, delta: text });
  }
  /** Pass a complete wire argument string when supplied separately by the protocol. */
  end(raw = this.draft, continuation: Json = {}) {
    if (raw === undefined) return this.sink.invalidTool("The provider omitted the tool input.");
    if (!this.draft) this.sink.sample("toolcall", raw);
    let input: ToolCallInput;
    if (this.encoding === "native-text") input = { kind: "freeform", text: raw };
    else {
      let value: Json;
      try { value = JSON.parse(raw); }
      catch { return this.sink.invalidTool("The provider returned invalid tool JSON."); }
      if (this.encoding === "text-envelope") {
        const result = envelope.safeParse(value);
        if (!result.success) return this.sink.invalidTool("The provider returned invalid freeform tool input.");
        input = { kind: "freeform", text: result.data.input };
        if (input.text) this.sink.emit({ type: "part.delta", partId: this.partId, delta: input.text });
      } else input = { kind: "structured", value };
    }
    this.sink.emit({ type: "part.end", partId: this.partId, input, continuation });
  }
}
