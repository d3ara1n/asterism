import type { ReactNode } from "react";
import type { UiText } from "./i18n.ts";
import type { Json } from "./json.ts";
import { reference, type ContractReference } from "./presentation.ts";
import type { RecordContract, SessionRecord } from "./records.ts";

/** Host-provided queries: records carry only identities, while the host resolves titles, type names, and tool labels. */
export interface RecordRenderContext {
  /** An object's title across the entire history; objects that were removed or belong to other branches can still be resolved. */
  resourceTitle(id: string): string;
  resourceLabel(kind: string): UiText;
  /** Localized name of a tool by its model-facing name and implementation contract; null when no view declares one. */
  toolLabel(name: string, implementation: string | null): string | null;
  /** Format copy as plain text in the current UI language for composing summaries. */
  text(value: UiText): string;
  /** Contracts wrapping other records borrow the wrapped record's view; return null when unregistered or undecodable. */
  describe(record: SessionRecord): RecordView | null;
}
export type RecordPreviewPriority = "primary" | "detail" | "omit";
export type RecordViewStatus = "incomplete";
export interface RecordRendererDefinition<D> {
  /** Short event or action label naming what happened, rendered in the primary history slot. */
  title(data: D, context: RecordRenderContext, record: SessionRecord): UiText;
  /** Optional single-line landmark cue that identifies this occurrence among peers; the host folds whitespace and truncates. */
  detail?(data: D, context: RecordRenderContext, record: SessionRecord): UiText | null | undefined;
  /** Optional untruncated plain text exposed for the history row's copy action; omit when the record has no copyable content. */
  copyText?(data: D, context: RecordRenderContext, record: SessionRecord): string | null | undefined;
  /** Event-level icon rendered by the host in the leading media slot. */
  icon?: ReactNode | ((data: D, record: SessionRecord) => ReactNode);
  /** Role of this record in session list previews; defaults to "detail". */
  preview?: RecordPreviewPriority | ((data: D, record: SessionRecord) => RecordPreviewPriority);
  /** Optional record state rendered uniformly by the host as a trailing indicator. */
  status?(data: D, record: SessionRecord): RecordViewStatus | null | undefined;
}
export interface RecordView {
  title: UiText;
  detail?: UiText;
  copyText?: string;
  icon?: ReactNode;
  /** Role of this record in session list previews; omitted defaults to "detail". */
  preview?: RecordPreviewPriority;
  status?: RecordViewStatus;
}
export interface RecordRenderer {
  contract: ContractReference;
  resolve(record: SessionRecord, context: RecordRenderContext): RecordView | null;
}

/** Declare history presentation by record contract; data enters the view only after contract decoding, otherwise the host displays an unknown record. */
export function recordRenderer<D extends Json>(contract: RecordContract<D>, definition: RecordRendererDefinition<D>): RecordRenderer {
  return { contract: reference(contract), resolve(record, context) {
    const decoded = contract.decode(record);
    if (decoded?.status !== "known") return null;
    const { data } = decoded;
    const { detail, copyText, icon, preview, status } = definition;
    const resolvedDetail = detail?.(data, context, record);
    const resolvedCopyText = copyText?.(data, context, record);
    const resolvedPreview = typeof preview === "function" ? preview(data, record) : preview;
    const resolvedStatus = status?.(data, record);
    return {
      title: definition.title(data, context, record),
      ...(resolvedDetail != null ? { detail: resolvedDetail } : {}),
      ...(resolvedCopyText && resolvedCopyText.trim() ? { copyText: resolvedCopyText } : {}),
      icon: typeof icon === "function" ? icon(data, record) : icon,
      ...(resolvedPreview === undefined ? {} : { preview: resolvedPreview }),
      ...(resolvedStatus != null ? { status: resolvedStatus } : {}),
    };
  } };
}
