/** Shared model protocol: independent of resource implementations, agent configuration, and host adapters. */
import type { LanguageModelProtocolId } from "./model-provider.ts";
import type { ModelTarget } from "./model-selection.ts";
import type { Json } from "./json.ts";
import type { LanguageModelInfo } from "./model-catalog.ts";
import type { ModelRequestPart } from "./model-input.ts";
import type { ContentReader } from "./content-runtime.ts";
import type { ToolFeedback, ToolOutcome, ToolInvocationInfo, ToolResult } from "./tool-result.ts";
import type { RequestTiming } from "./model-records.ts";
import type { Presentation } from "./presentation.ts";
import type { ErrorDetails } from "./error-details.ts";
import type { UsageSubject } from "./usage-subjects.ts";

/** Standard levels shared across the application; protocol encoding does not change public values. */
export const thinkingLevels = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
export type ThinkingLevel = typeof thinkingLevels[number];
export interface LanguageModelTarget extends ModelTarget { thinking?: ThinkingLevel }
export interface PromptBlock { id: string; text: string; source?: { id: string; plugin: string | null } }
export interface SystemPrompt { blocks: readonly PromptBlock[] }
/** Reasoning text is the plaintext delivered by the protocol, and summary is an independent summary; both can coexist or be empty, and neither fills the other.
 * continuation carries only native data such as signatures/ciphertext, shaped by the producing protocol; target projection determines whether it can be reused.
 */
/** Completed tool input in Asterism's vocabulary, independent of provider wire encoding. */
export type ToolCallInput = { kind: "structured"; value: Json } | { kind: "freeform"; text: string };
/** Unfinished generation for display and recording, never for execution. */
export interface ToolInputDraft { kind: ToolCallInput["kind"]; text: string }
export type ModelToolDeclaration = { name: string; description: string } & (
  { kind: "structured"; parameters: Json } | { kind: "freeform" }
);

export type ModelPart =
  | { kind: "thinking"; text: string; summary: string; continuation: Json }
  | { kind: "text"; text: string; continuation: Json }
  | { kind: "toolcall"; callId: string; name: string; input: ToolCallInput; continuation: Json };
export type ModelItem =
  | { kind: "input" | "context"; parts: readonly ModelRequestPart[] }
  // scope and adapter (the producing protocol's continuation format) constrain native data; they do not gate public content in cross-model requests.
  | { kind: "output"; parts: ModelPart[]; scope: string; adapter: string }
  | { kind: "result"; callId: string; name: string; outcome: ToolFeedback };

/** Check the projected request, including tool feedback, without resolving any file bytes. */
export function modelInputHasFiles(messages: readonly ModelItem[]): boolean {
  return messages.some(item => item.kind !== "output"
    && (item.kind === "result" ? item.outcome.model : item.parts).some(part => part.kind === "file"));
}

export interface Usage {
  input: number | null; output: number | null; total: number | null;
  reasoning: number | null; cacheRead: number | null; cacheWrite: number | null;
}
export type StreamPart =
  | { id: string; kind: "text" | "thinking" }
  | { id: string; kind: "toolcall"; callId: string; name: string; inputKind: ToolCallInput["kind"] };
/** Opaque protocol-owned prefix. Replay the entire checkpoint on the same protocol, including any readable text. */
export type NativeCheckpoint = {
  kind: "native"; protocol: LanguageModelProtocolId; payload: Json;
  /** A readable summary, when the protocol provides one. */
  text?: string;
  /** Unicode code points in readable history retained in the payload, separate from the summary. */
  retainedCharacters?: number;
};
export type ModelEvent =
  | { type: "compaction"; checkpoint: NativeCheckpoint }
  | { type: "part.start"; part: StreamPart }
  | { type: "part.delta"; partId: string; delta: string; channel?: "summary" }
  | { type: "part.end"; partId: string; input?: ToolCallInput; continuation?: Json }
  | { type: "finish"; reason: string; usage: Usage | null; responseId?: string; rawFinishReason?: string; source?: ModelSource; timing?: RequestTiming; response?: ModelResponse | null };
export type ModelSource = { model: string; adapter: string; scope: string };
/** Failure message is a standalone English summary; details preserve original diagnostic text and response data. */
export type ModelTermination =
  | { reason: "unknown" }
  | { reason: "completed" }
  | { reason: "cancelled" }
  | { reason: "failed"; origin: "model" | "software"; code: string; message: string; retryable: boolean; details?: ErrorDetails };
export type ModelCompletion = {
  usage: Usage | null;
  /** Provider-reported finish reason; null when generation ended before the provider reported one. */
  finishReason: string | null; rawFinishReason: string | null; providerResponseId: string | null;
  timing?: RequestTiming;
  /** How model generation ended, independently of subsequent tool execution. Generation-only measurements need not carry an execution outcome. */
  termination?: ModelTermination;
  /** Typed data declared and consumed by the domain; the public layer preserves unknown contracts. */
  extensions?: Presentation[];
};
/** Response blocks, including published tool inputs; consumers own timeline identity and one-time outcome persistence. */
export type ModelBlock = {
  responseId: string; requestParentId: string | null; ordinal: number; complete: boolean; continuation: Json; source: ModelSource;
  /** Permanently excluded from model context by the request owner, independent of block or tool completion. */
  phantom?: boolean;
  /** Terminal state is delivered once with the actual response block having the highest ordinal; null for all other blocks. */
  completion?: ModelCompletion | null;
  /** Block generation start and end times (millisecond timestamps); blocks finalized before generation ends have a null end time, and unrecorded times are omitted. See outcome for tool execution times. */
  startedAt?: number; endedAt?: number | null;
} & (
  | { kind: "thinking"; text: string; summary: string }
  | { kind: "text"; text: string }
  | { kind: "toolcall"; callId: string; name: string; input: ToolCallInput | null; draft: ToolInputDraft | null; outcome: ToolOutcome | null;
      /** Original input preview identity; available even when execution never produced an outcome. */
      invocation?: ToolInvocationInfo }
);
export type ModelLiveBlock = { id: string; responseId: string; ordinal: number } & (
  | { kind: "text"; text: string; endedAt: number | null }
  | { kind: "thinking"; text: string; startedAt: number; endedAt: number | null }
  | { kind: "toolcall"; name: string; input: ToolCallInput | null; draft: ToolInputDraft | null; state: "input" | "ready" | "executing";
      invocation: ToolInvocationInfo | null; result: Extract<ToolResult, { kind: "running" }> | null;
      /** One-shot attention time, present only in live execution; history does not replay notices. */
      noticeAt?: number }
);
/** Model generation facts, in ordinal order, before any tool outcomes are available. */
export type ModelGeneratedBlock = { kind: ModelBlock["kind"]; generated: boolean };
/** Diagnostic message is a failure/warning summary; raw exception text and payloads belong in details. */
export type ModelRunEvent =
  | { type: "block"; block: ModelBlock }
  | { type: "tool.begin"; block: Extract<ModelBlock, { kind: "toolcall" }> }
  | { type: "tool.complete"; block: Extract<ModelBlock, { kind: "toolcall" }> }
  | { type: "progress"; blocks: readonly ModelLiveBlock[] }
  | { type: "diagnostic"; origin: "model" | "software"; code: string; message: string; level: "error" | "warning"; details?: ErrorDetails; responseId?: string; omittedFiles?: readonly string[] };
/** Deliver execution events synchronously; consumers save finalized records, exceptions stop execution, and no further events are delivered after returning. */
export interface ModelRunObserver { event(event: ModelRunEvent): undefined }
/** Request identity for HTTP and the usage ledger; does not enter model messages, history, or resource authorization. */
export interface ModelRequestIdentity {
  userAgent?: string;
  /** Stable within an Asterism workspace session for usage attribution; may be omitted outside a session. */
  sessionId?: string;
  /** Stable identifier for one prompt-prefix conversation (used for cache and routing affinity); omit for one-off calls. */
  conversationId?: string;
  /** Optional plugin-defined purpose identifier (e.g. `naming`). The host groups usage by plugin and purpose, and shows this value verbatim. */
  purpose?: string;
  /** Subjects this request used, such as prompt sections; recorded with the request when it settles. Invalid subjects are logged and omitted. */
  usage?: readonly UsageSubject[];
}
/** Transient metadata from the actual HTTP response; contains no request credentials or body and is not automatically written to history. */
export interface ModelResponse {
  connection: { id: string };
  endpoint: string;
  model: string;
  status: number;
  receivedAt: number;
  headers: Readonly<Record<string, string>>;
}
export interface ModelToolCall { callId: string; name: string; input: ToolCallInput }
export interface ModelToolObserver {
  prepared?(call: ModelToolCall, info: ToolInvocationInfo): void;
  started?(call: ModelToolCall, info: ToolInvocationInfo): void;
  /** An accepted invocation requested attention at execution start, independently of its progress or completion. */
  noticed?(call: ModelToolCall): void;
  published?(call: ModelToolCall, data: Json): void;
}
/** Executable tools supplied by the requesting paradigm or a host-bound request environment. */
export interface ModelTools {
  readonly declarations: readonly ModelToolDeclaration[];
  preview?(name: string, input: ToolCallInput | null): ToolInvocationInfo;
  execute(calls: readonly ModelToolCall[], signal: AbortSignal,
    settle: (call: ModelToolCall, outcome: ToolOutcome) => void, observer: ModelToolObserver): Promise<void>;
}
export interface ModelRunRequest extends ModelRequestIdentity {
  /** Opaque conversation position returned in output blocks; the caller owns its meaning. */
  requestParentId: string | null;
  target: LanguageModelTarget;
  system: SystemPrompt;
  /** Native prefix before the retained messages, independent of model and provider identity. */
  checkpoint?: NativeCheckpoint;
  messages: ModelItem[];
  tools?: ModelTools;
  /** Synchronously package domain data after final request preparation; delivered with the actual response's completion. */
  completionExtensions?: (context: ModelRequestContext) => readonly Presentation[];
  /** Pure selection of permanently excluded ordinals at generation close, before publishing any blocks. */
  contextPhantoms?: (blocks: readonly ModelGeneratedBlock[]) => ReadonlySet<number>;
  signal: AbortSignal;
  observer: ModelRunObserver;
}
export type ModelRunResult = {
  responseId: string | null; source: ModelSource | null; completion: ModelCompletion | null; tools: readonly ToolOutcome[];
  /** Metadata from the last HTTP response received during this call; null if none was received, and excluded from response blocks and history. */
  response: ModelResponse | null;
  /** Measured timing for this call; still available for transient feedback when no terminal state was obtained. */
  timing: RequestTiming | null;
} & ({ reason: "completed" } | { reason: "cancelled" } | { reason: "failed"; code: string; details?: ErrorDetails; retryable?: boolean });
/** The final request's input context; an independent copy for domain extension producers to read. */
export interface ModelRequestContext {
  system: SystemPrompt;
  tools: readonly ModelToolDeclaration[];
}
export interface StreamRequest extends ModelRequestIdentity {
  target: LanguageModelTarget;
  system: SystemPrompt;
  /** Native prefix before the retained messages, independent of model and provider identity. */
  checkpoint?: NativeCheckpoint;
  messages: ModelItem[];
  /** Request one native compaction event followed by finish in place of response parts. */
  compact?: boolean;
  /** The output limit for this completion; uses the smaller of this value and the model's configured limit. */
  maxOutputTokens?: number;
  tools?: ModelToolDeclaration[];
  signal: AbortSignal;
}
export interface ModelInputOptions { content?: ContentReader }
export interface LanguageModelServices {
  /** Check explicit request input and target without sending a model request or saving state. */
  validate(request: Pick<StreamRequest, "target" | "system" | "messages" | "checkpoint" | "compact" | "signal" | "userAgent" | "sessionId" | "conversationId">, options?: ModelInputOptions): Promise<void>;
  stream(request: StreamRequest, options?: ModelInputOptions): AsyncIterable<ModelEvent>;
  /** One request and its tool batch; neither saves history nor drives the next request. */
  run(request: ModelRunRequest, options?: ModelInputOptions): Promise<ModelRunResult>;
  /** Current configured metadata for models whose model and provider are enabled; listing does not probe credentials or connectivity. */
  list(): readonly LanguageModelInfo[];
}
