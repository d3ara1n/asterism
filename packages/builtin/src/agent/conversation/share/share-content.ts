import { displayInputParts, inputFileName, type AgentMessageSender, type CatalogLanguageModel } from "@asterism-app/builtin-api/contracts";
import { parseModelExpression, thinkingLevels } from "@asterism-app/sdk/contracts";
import { marked, type Token } from "marked";
import type { TimelineItem } from "../timeline";
import type { TurnMeasurement, TurnMetricsData } from "../turn-metrics";
import { diagnosticModel, recordedScope } from "../../diagnostics/cost";
import { tokensPerSecond } from "../../diagnostics/performance";

type RecordedModel = NonNullable<TurnMeasurement["replyModel"]>;

export interface ShareMessage {
  id: string;
  turnId: string;
  /** Null marks the Agent's own final reply. */
  sender: AgentMessageSender | null;
  createdAt: string | null;
  markdown: string;
  attachments: string[];
  /** Final replies carry the recorded model and the measurements of their turn. */
  reply: { model: RecordedModel | null; metrics: TurnMetricsData } | null;
}

/** The selection list names inline components without changing the archived Markdown. */
export function shareSelectionSummary(markdown: string, widgetTitle: string): string {
  function summarize(token: Token): string {
    if (token.type === "code" && token.lang?.split(/\s/u)[0]?.toLowerCase() === "widget") return widgetTitle;
    if ((token.type === "blockquote" || token.type === "list_item") && token.tokens) return token.tokens.map(summarize).join(" ");
    if (token.type === "list") return token.items.map(summarize).join(" ");
    return token.raw;
  }
  const text = /widget/iu.test(markdown) ? marked.lexer(markdown).map(summarize).join(" ") : markdown;
  return text.replace(/\s+/gu, " ").trim();
}

/** Only saved inputs and final replies participate; process output and live blocks never become share content. */
export function shareMessages(items: readonly TimelineItem[]): ShareMessage[] {
  let turnId = "";
  let turnStart = 0;
  const messages: ShareMessage[] = [];
  for (const item of items) {
    if (item.kind === "message") {
      if (item.startsTurn || !turnId) { turnId = item.id; turnStart = messages.length; }
      const parts = displayInputParts(item);
      const markdown = parts.flatMap(part => part.kind === "text" ? [part.text] : []).join("\n\n");
      const attachments = parts.flatMap(part => part.kind === "text" ? [] : [inputFileName(part)]);
      if (markdown.trim() || attachments.length) messages.push({ id: item.id, turnId, sender: item.sender, createdAt: item.createdAt, markdown, attachments, reply: null });
    } else if (item.kind === "turn-metrics") {
      // The reading window may begin with a steer input after the original turn start.
      for (let index = turnStart; index < messages.length; index++) messages[index]!.turnId = item.inputId;
      if (item.replyMarkdown !== null) messages.push({
        id: item.id, turnId: item.inputId, sender: null, createdAt: item.replyCreatedAt, markdown: item.replyMarkdown, attachments: [],
        reply: { model: item.replyModel, metrics: item.metrics },
      });
      turnStart = messages.length;
    }
  }
  return messages;
}

export function initialShareSelection(messages: readonly ShareMessage[], anchor: string): Set<string> {
  const message = messages.find(message => message.id === anchor);
  return new Set(messages.filter(candidate => message && candidate.turnId === message.turnId).map(message => message.id));
}

/**
 * A plain toggle flips one message. A range toggle applies the clicked message's new state
 * to every candidate between it and the previously toggled message, inclusive.
 */
export function toggleShareSelection(candidates: readonly ShareMessage[], selected: ReadonlySet<string>, id: string,
  rangeFrom: string | null): Set<string> {
  const end = candidates.findIndex(message => message.id === id);
  if (end < 0) return new Set(selected);
  const start = rangeFrom === null ? -1 : candidates.findIndex(message => message.id === rangeFrom);
  const [from, to] = start < 0 ? [end, end] : [Math.min(start, end), Math.max(start, end)];
  const value = !selected.has(id);
  const next = new Set(selected);
  for (const message of candidates.slice(from, to + 1)) {
    if (value) next.add(message.id); else next.delete(message.id);
  }
  return next;
}

/**
 * Older pages extend the excerpt backwards only. The reread also covers the already captured range;
 * keeping the captured messages as they are prevents output saved after sharing opened from entering the dialog.
 */
export function prependEarlierShareMessages(loaded: readonly ShareMessage[], current: readonly ShareMessage[]): ShareMessage[] {
  const known = new Set(current.map(message => message.id));
  const overlap = loaded.findIndex(message => known.has(message.id));
  return [...loaded.slice(0, overlap < 0 ? loaded.length : overlap), ...current];
}

/** Adjacent messages of one turn form a group. */
export function shareTurnGroups(messages: readonly ShareMessage[]): ShareMessage[][] {
  const groups: ShareMessage[][] = [];
  for (const message of messages) {
    const group = groups.at(-1);
    if (group && group[0]!.turnId === message.turnId) group.push(message); else groups.push([message]);
  }
  return groups;
}

/**
 * The configured display name, otherwise the upstream model ID. Provider identity never appears:
 * scope carries the upstream ID directly, and older expression-only records drop the provider prefix and a thinking-level suffix.
 */
export function shareModelName(recorded: RecordedModel, models: readonly CatalogLanguageModel[]): string | null {
  const configured = diagnosticModel(recorded, models);
  if (configured) return configured.name;
  const scope = recordedScope(recorded.modelScope);
  if (scope) return scope[3];
  const expression = parseModelExpression(recorded.model);
  if (!expression) return null;
  const level = thinkingLevels.find(level => expression.model.endsWith(`:${level}`));
  return level ? expression.model.slice(0, -level.length - 1) : expression.model;
}

export const shareDetailKinds = ["time", "model", "cache", "speed", "duration"] as const;
export type ShareDetailKind = typeof shareDetailKinds[number];
export type ShareDetail =
  | { kind: "time"; at: string }
  | { kind: "model"; name: string }
  | { kind: "cache"; read: number; input: number }
  | { kind: "speed"; tokensPerSecond: number }
  | { kind: "duration"; ms: number };

/** Details in display order; hidden and unavailable values are omitted rather than shown as placeholders. Turn measurements match the conversation's turn summary. */
export function shareDetails(message: ShareMessage, shown: ReadonlySet<ShareDetailKind>, models: readonly CatalogLanguageModel[]): ShareDetail[] {
  const details: ShareDetail[] = [];
  if (shown.has("time") && message.createdAt) details.push({ kind: "time", at: message.createdAt });
  if (!message.reply) return details;
  const { model, metrics } = message.reply;
  const name = shown.has("model") && model ? shareModelName(model, models) : null;
  if (name) details.push({ kind: "model", name });
  if (shown.has("cache") && metrics.cache && metrics.cache.input > 0) details.push({ kind: "cache", read: metrics.cache.read, input: metrics.cache.input });
  const speed = shown.has("speed") ? tokensPerSecond(metrics.performance.rates.output) : null;
  if (speed !== null) details.push({ kind: "speed", tokensPerSecond: speed });
  if (shown.has("duration") && metrics.performance.timed > 0) details.push({ kind: "duration", ms: metrics.performance.durationMs });
  return details;
}

/** Plain text inside Markdown: one line, with emphasis, code, link, and HTML markers escaped. */
const markdownText = (value: string) => value.replace(/[\r\n]+/g, " ").replace(/[\\`*_[\]<>~]/g, "\\$&");

/** Attachments stay named references; exporting never opens their content source. Details close each message as one italic line. */
export function shareMarkdown(messages: readonly ShareMessage[], label: (message: ShareMessage) => string,
  details: (message: ShareMessage) => readonly string[] = () => []): string {
  return messages.map(message => {
    const line = details(message).map(markdownText).join(" · ");
    return [
      `## ${label(message).replace(/[\r\n]/g, " ")}`,
      message.markdown,
      ...message.attachments.map(name => `> 📎 ${name.replace(/[\r\n]/g, " ")}`),
      line && `*${line}*`,
    ].filter(Boolean).join("\n\n");
  }).join("\n\n---\n\n") + "\n";
}
