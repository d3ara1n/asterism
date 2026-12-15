import type { ReactNode } from "react";
import type { RecordPreviewPriority, UiText } from "@asterism-app/sdk/contracts";
import type { RecordRenderContext } from "@asterism-app/sdk/renderer";
import type { SessionPreview, SessionPreviewObject } from "@asterism-app/runtime/shared/session";
import type { ViewRegistry } from "../modules/registry";
import { resolveToolLabel } from "../modules/tool-label";
import { toRecord } from "@asterism-app/runtime/plugins/records";
import { historyMessages } from "../messages/history";

export interface PreviewTextFormatter {
  text(value: UiText): string;
  formatMessage(message: { id: string; defaultMessage: string }): string;
}

export interface PreviewHistoryItem {
  id: string;
  createdAt: string;
  icon?: ReactNode;
  text: string;
  sourceTitle?: string;
  priority: Exclude<RecordPreviewPriority, "omit">;
}

export interface PreviewResourceSummary {
  visible: readonly SessionPreviewObject[];
  overflow: number;
  total: number;
}

const collapseWhitespace = (value: string): string => value.slice(0, 320).replace(/\s+/gu, " ").trim();

export function summarizePreviewObjects(objects: readonly SessionPreviewObject[], maxVisible = 5): PreviewResourceSummary {
  const visible = objects.slice(0, maxVisible);
  return { visible, overflow: Math.max(0, objects.length - visible.length), total: objects.length };
}

/**
 * Pick recent records for a session preview card using plugin-declared preview priorities.
 * Prefers "primary" records and falls back to "detail" when none exist; omits "omit" and unknown records.
 * Returned items are ordered chronologically (oldest to newest) so the final row carries the latest activity.
 */
export function selectPreviewHistory(
  preview: SessionPreview,
  views: Pick<ViewRegistry, "record" | "resource" | "toolLabel">,
  formatter: PreviewTextFormatter,
  limit = 3,
): PreviewHistoryItem[] {
  if (limit <= 0 || preview.recent.length === 0) return [];
  const context: RecordRenderContext = {
    resourceTitle: id => preview.resourceTitles[id] ?? formatter.formatMessage(historyMessages.unknownResource),
    resourceLabel: kind => views.resource(kind).label,
    toolLabel: (name, implementation) => {
      const label = resolveToolLabel(name, implementation, views);
      return label ? formatter.text(label) : null;
    },
    text: value => formatter.text(value),
    describe: item => views.record(item, context),
  };
  type Candidate = PreviewHistoryItem & { sourceId?: string; sourceKind?: string };
  const primary: Candidate[] = [];
  const detail: Candidate[] = [];
  for (let index = preview.recent.length - 1; index >= 0; index--) {
    const node = preview.recent[index]!;
    const view = views.record(toRecord(node, index + 1), context);
    if (!view) continue;
    const priority: RecordPreviewPriority = view.preview ?? "detail";
    if (priority === "omit") continue;
    const titleText = collapseWhitespace(formatter.text(view.title));
    const detailText = view.detail !== undefined ? collapseWhitespace(formatter.text(view.detail)) : "";
    const text = priority === "primary"
      ? (detailText || titleText)
      : (titleText && detailText ? `${titleText} · ${detailText}` : (titleText || detailText));
    if (!text) continue;
    const sourceResource = node.source?.resource ?? null;
    const candidate: Candidate = {
      id: node.id,
      createdAt: node.createdAt,
      icon: view.icon,
      text,
      sourceId: sourceResource?.id,
      sourceKind: sourceResource?.kind,
      sourceTitle: sourceResource ? (preview.resourceTitles[sourceResource.id] ?? undefined) : undefined,
      priority,
    };
    if (priority === "primary") {
      primary.push(candidate);
      if (primary.length >= limit) break;
    } else if (detail.length < limit) {
      detail.push(candidate);
    }
  }
  const chosen = (primary.length > 0 ? primary : detail).reverse();
  if (chosen.length === 0) return [];
  const distinctSources = new Set(chosen.map(item => item.sourceId).filter((id): id is string => id !== undefined));
  const kindCounts = new Map<string, number>();
  for (const object of preview.objects) kindCounts.set(object.kind, (kindCounts.get(object.kind) ?? 0) + 1);
  return chosen.map(({ sourceId: _sourceId, sourceKind, sourceTitle, ...item }) => {
    const showSource = sourceTitle !== undefined && (distinctSources.size > 1 || (sourceKind !== undefined && (kindCounts.get(sourceKind) ?? 0) > 1));
    return showSource ? { ...item, sourceTitle } : item;
  });
}
