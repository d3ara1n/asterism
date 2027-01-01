import type { ModelCredential, LanguageModelProtocolId, NativeCheckpoint } from "@asterism-app/sdk/contracts";
import type { Compatibility } from "../compatibility.ts";
import type { Finish, ModelEvent, ModelInput, ModelReceipt } from "../contract.ts";
import { jsonSchema, type Json } from "../../shared/model.ts";
import type { Body } from "../request-encoding.ts";

/** Resolved domain input, after history projection, cap selection and reasoning capability gating. */
export interface ProtocolRequest extends Omit<ModelInput, "checkpoint"> {
  checkpoint?: Body[];
  purpose: "probe" | "execution";
  stream: boolean;
  instructions?: string;
  compatibility: Compatibility;
}

export type { Finish } from "../contract.ts";
export interface StreamSink {
  readonly received: Pick<ModelReceipt, "usage">;
  identify(id: string): void;
  /** Measure actual wire fragments, not synthetic separators or unwrapped tool content. */
  sample(kind: "toolcall" | "text" | "thinking", text: string): void;
  /** A truncated draft can precede the provider's final reason and usage. */
  invalidTool(message: string): void;
  emit(event: Exclude<ModelEvent, Finish>): void;
  /** Record the protocol terminal state. The host delivers it after draining any trailing usage. */
  finish(reason: string, rawFinishReason?: string): void;
}

/** One decoder per invocation. Accepts either a single JSON result or successive stream events. */
export interface ProtocolDecoder {
  accept(event: Body): void;
  checkpoint?(finish: Finish): NativeCheckpoint;
}

export interface LanguageModelProtocol {
  readonly id: LanguageModelProtocolId;
  readonly continuationFormat: string;
  endpoint(base: string): string;
  streamErrorStatus?(type: string): number | undefined;
  /** The host owns model, stream, sampling and extraBody. Protocols add their native fields. */
  encode(request: ProtocolRequest, body: Body, headers: Headers): void;
  decoder(request: ProtocolRequest, sink: StreamSink): ProtocolDecoder;
  /** JSON and streamed probes validate the same terminal response. */
  probeSucceeded(body: Body): boolean;
  streamProbe?: {
    required(credential: ModelCredential): boolean;
    response(event: Body): Body | undefined;
  };
  compaction?: {
    encode(checkpoint: NativeCheckpoint): Body[];
    /** A standalone operation owns its JSON request instead of extending a streaming generation. */
    standalone?(base: string, request: ProtocolRequest): { url: string; body: Body };
    rejectsCheckpoint?(body: unknown): boolean;
  };
  headers(credential: ModelCredential): Headers;
}

export function pickNative(value: unknown, keys: readonly string[]): Record<string, Json> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const record = value as Record<string, unknown>;
  const picked: Record<string, Json> = {};
  for (const key of keys) if (record[key] !== undefined) picked[key] = jsonSchema.parse(record[key]);
  return picked;
}

export function bearerHeaders(credential: ModelCredential): Headers {
  const headers = new Headers({ accept: "application/json" });
  if (credential.kind !== "none") headers.set("authorization", `Bearer ${credential.kind === "oauth" ? credential.accessToken : credential.key}`);
  return headers;
}
