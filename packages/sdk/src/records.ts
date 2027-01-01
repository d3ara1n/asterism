import { z } from "zod";
import type { Json } from "./json.ts";
import type { Source } from "./workspace.ts";

/** Public envelope for session records: the host maps its storage format to this envelope, and plugins decode by contract without depending on internal node structure. */
export interface RecordRef { readonly id: string }
export interface RecordInfo {
  readonly id: string;
  readonly sessionId: string;
  readonly parentId: string | null;
  /** Append order within the session, starting at 1. */
  readonly sequence: number;
  readonly createdAt: string;
  readonly contract: RecordRef;
  /** Writer; stamped by the host according to the write channel, while the associated object belongs in data. */
  readonly source: Source;
  /** Opaque group assigned by the writer; absent for ungrouped records. */
  readonly group?: string;
  /** Present for operations published before completion; false after their one-time result is stored. */
  readonly pending?: boolean;
}
export interface SessionRecord extends RecordInfo {
  /** Model-visible text written by the platform, consumed when executors project context; recipient being null means all executors. */
  readonly context: { readonly text: string; readonly recipient: string | null } | null;
  readonly data: Json;
}
export type RecordPreviewPriority = "primary" | "detail" | "omit";
export type RecordPreview<D = Json> = RecordPreviewPriority | ((data: D, record: SessionRecord) => RecordPreviewPriority);
export type ResolvedRecordPreview = RecordPreviewPriority | ((record: SessionRecord) => RecordPreviewPriority);
export type Decoded<D> =
  | { readonly status: "known"; readonly record: SessionRecord; readonly data: D }
  | { readonly status: "unknown"; readonly record: SessionRecord; readonly reason: "invalid_data" };
export interface RecordContract<D extends Json = Json> extends RecordRef {
  /** Decodes persisted JSON into D; record writers encode D through the same schema. */
  readonly schema: z.ZodType<D>;
  /** Role of this record in previews and filtered history queries; omitted defaults to "detail". */
  readonly preview?: ResolvedRecordPreview;
  /** Return null when the record does not belong to this contract; compatibility and transformations are determined by the schema, and failure preserves the raw record. */
  decode(record: SessionRecord): Decoded<D> | null;
  /** Decode a batch in its supplied order, omitting other contracts and retaining unknown matching records. */
  decodeAll(records: readonly SessionRecord[]): Decoded<D>[];
}
const decodedPreviewHandlers = new WeakMap<(record: SessionRecord) => RecordPreviewPriority, (data: unknown, record: SessionRecord) => RecordPreviewPriority>();

export function defineRecord<D extends Json>(id: string, definition: {
  schema: z.ZodType<D>;
  preview?: RecordPreview<D>;
}): RecordContract<D> {
  const { schema, preview } = definition;
  const decode = (record: SessionRecord): Decoded<D> | null => {
    if (record.contract.id !== id) return null;
    const data = structuredClone(record.data);
    try {
      const parsed = schema.safeParse(data);
      return parsed.success ? { status: "known", record, data: parsed.data } : { status: "unknown", record, reason: "invalid_data" };
    } catch { return { status: "unknown", record, reason: "invalid_data" }; }
  };
  const resolvedPreview: ResolvedRecordPreview | undefined = preview === undefined ? undefined
    : typeof preview === "string" ? preview
      : (record: SessionRecord) => {
        const decoded = decode(record);
        if (decoded?.status !== "known") return "detail";
        try { return preview(decoded.data, record); }
        catch { return "detail"; }
      };
  if (typeof resolvedPreview === "function" && typeof preview === "function") {
    decodedPreviewHandlers.set(resolvedPreview, (data, record) => {
      try { return preview(data as D, record); }
      catch { return "detail"; }
    });
  }
  return {
    id, schema, ...(resolvedPreview === undefined ? {} : { preview: resolvedPreview }), decode,
    decodeAll(records) {
      return records.flatMap(record => {
        const value = decode(record);
        return value ? [value] : [];
      });
    },
  };
}
export function resolveRecordPreview(contract: RecordContract | undefined, record: SessionRecord): RecordPreviewPriority {
  const preview = contract?.preview;
  if (preview === undefined) return "detail";
  return typeof preview === "string" ? preview : preview(record);
}
export function resolveDecodedRecordPreview<D extends Json>(contract: RecordContract<D>, data: D, record: SessionRecord): RecordPreviewPriority | undefined {
  const preview = contract.preview;
  if (preview === undefined) return undefined;
  if (typeof preview === "string") return preview;
  const handler = decodedPreviewHandlers.get(preview);
  return handler ? handler(data, record) : preview(record);
}
export type OperationData<I extends Json, O extends Json> = { input: I; output: O | null };
export interface OperationRecordContract<I extends Json = Json, O extends Json = Json> extends RecordContract<OperationData<I, O>> {
  readonly inputSchema: z.ZodType<I>;
  readonly outputSchema: z.ZodType<O>;
}
/** Publish input with begin, then fill output once with complete; identity and input remain fixed. */
export function defineOperationRecord<I extends Json, O extends Json>(id: string, definition: {
  input: z.ZodType<I>; output: z.ZodType<O>;
  preview?: RecordPreview<OperationData<I, O>>;
}): OperationRecordContract<I, O> {
  return { ...defineRecord(id, { schema: z.strictObject({ input: definition.input, output: definition.output.nullable() }), preview: definition.preview }),
    inputSchema: definition.input, outputSchema: definition.output };
}
/** timeline reads the complete ancestor path to the snapshot tip; session reads all session records within the snapshot's upper bound in save order. */
export interface RecordQuery {
  readonly scope: "timeline" | "session";
  /** Inclusive lower and exclusive upper positions in the selected scope, before filtering. */
  readonly from?: string;
  readonly before?: string;
  readonly contracts?: readonly string[];
  readonly ids?: readonly string[];
  /** Emitting resource identity; null selects records without an emitting resource. */
  readonly source?: string | null;
  /** Exact group; null selects only ungrouped records, omission selects all groups and ungrouped records. */
  readonly group?: string | null;
  /** Select the first or last matches in append order; results always retain append order. */
  readonly edge?: "first" | "last";
  readonly limit?: number;
}
/** Synchronous history metadata on both runtime and renderer snapshots. */
export interface RecordIndex {
  /** Identities, ancestry, and provenance without materializing record bodies. */
  index(query: RecordQuery): readonly RecordInfo[];
  /** Last match in append order, or null. Reads no body and includes pending operations. */
  lastInfo(query: Omit<RecordQuery, "edge" | "limit">): RecordInfo | null;
}
/** An observation handle fixed at one read position; reads records on demand and does not switch to the latest state after await. */
export interface SessionView {
  readonly id: string;
  readonly title: string;
  readonly records: RecordIndex & {
    all(query: RecordQuery): readonly SessionRecord[];
    /** The earliest matching record; returns unknown if it cannot be decoded, without skipping it. */
    first<D extends Json>(contract: RecordContract<D>, query: RecordQuery): Decoded<D> | null;
    /** The latest matching record, located by scope and contract; decodes only that record and returns unknown if undecodable, without falling back. */
    last<D extends Json>(contract: RecordContract<D>, query: RecordQuery): Decoded<D> | null;
    query<D extends Json>(contract: RecordContract<D>, query: RecordQuery): Decoded<D>[];
  };
}
