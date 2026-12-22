import type { ModelCredential, LanguageModelProtocolId, NativeCheckpoint, Usage } from "@asterism-app/sdk/contracts";
import type { Compatibility } from "../compatibility.ts";
import type { ModelEvent, ModelInput } from "../contract.ts";
import { jsonSchema, type Json } from "../../shared/model.ts";
import type { Body } from "../request-encoding.ts";

/** Resolved domain input, after history projection, cap selection and reasoning capability gating. */
export interface ProtocolRequest extends ModelInput {
  purpose: "probe" | "execution";
  stream: boolean;
  instructions?: string;
  compatibility: Compatibility;
}

export type Finish = Extract<ModelEvent, { type: "finish" }>;
export interface StreamSink {
  responseId?: string;
  usage: Usage | null;
  /** Sample tool fragments before unwrapping them, and checkpoint text not emitted as a public part. */
  sample(kind: "toolcall" | "text", text: string): void;
  /** A truncated draft can precede the provider's final reason and usage. */
  invalidTool(message: string): void;
  emit(event: Exclude<ModelEvent, Finish>): void;
  /** Record the protocol terminal state. The host delivers it after draining any trailing usage. */
  finish(reason: string, rawFinishReason?: string): void;
}

/** One decoder per invocation. An unexpected EOF with no finish is an interrupted generation. */
export interface ProtocolDecoder {
  accept(event: Body): void;
  end?(): void;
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
  /** Validate a non-streaming connection test, not a model generation. */
  probeSucceeded(body: Body): boolean;
  restore(value: Json): Record<string, Json>;
  replaysThinking(part: { text: string; summary: string }, continuation: Record<string, Json>, options: Compatibility): boolean;
  compaction?: {
    validate(checkpoint: NativeCheckpoint): void;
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
