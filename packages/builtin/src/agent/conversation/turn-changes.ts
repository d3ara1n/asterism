import { agentChangeReportSchema, type AgentChangeReport } from "@asterism-app/builtin-api/contracts";
import type { ModelBlock, RecordInfo, ResourceRef, ToolOutcome } from "@asterism-app/sdk/contracts";
import { composeChangePatches, type ComposedPatch } from "./compose-change-patches.ts";

type Location = AgentChangeReport["before"];
type Source = { ref: ResourceRef; title: string };
type Chain = { reports: AgentChangeReport[]; conflicted: boolean };
type Group = { resource: Source; chains: Chain[]; byLocation: Map<string, Chain> };
export interface TurnFileChange {
  before: Location;
  after: Location;
  net: ComposedPatch | null;
  steps: readonly AgentChangeReport["patch"][];
}
export interface TurnResourceChanges { resource: Source; files: readonly TurnFileChange[] }
export interface TurnChanges {
  groups: readonly TurnResourceChanges[];
  added: number;
  removed: number;
  files: number;
  partial: boolean;
}

function* readReports(outcome: ToolOutcome, sessionId: string): Iterable<[Source, AgentChangeReport]> {
  const { data, resource: target } = outcome;
  if (outcome.kind !== "succeeded" && outcome.kind !== "partial") return;
  if (!data || typeof data !== "object" || !("agentReports" in data) || !Array.isArray(data.agentReports)) return;
  for (const value of data.agentReports) {
    const parsed = agentChangeReportSchema.safeParse(value);
    if (!parsed.success) continue;
    const report = parsed.data;
    const resource = report.resource ?? (target && {
      ref: { sessionId, id: target.id, kind: target.kind }, title: target.title,
    });
    if (resource) yield [resource, report];
  }
}

function same(a: Location, b: Location) {
  return a === null ? b === null : b !== null && a.location === b.location && a.digest !== null && a.digest === b.digest;
}

function summarize(chain: Chain): TurnFileChange | null {
  const { reports } = chain;
  const before = reports[0]!.before, after = reports.at(-1)!.after;
  const continuous = !chain.conflicted && reports.every((report, i) => !i || same(reports[i - 1]!.after, report.before));
  if (continuous && same(before, after)) return null;
  const net = continuous ? composeChangePatches(reports) : null;
  return { before, after, net, steps: net ? [] : reports.map(report => report.patch) };
}

/** Aggregate recorded calls on the turn's branch, never the visible timeline or the current resources. */
export function turnChanges(blocks: readonly { record: RecordInfo; block: ModelBlock }[]): TurnChanges | null {
  const groups = new Map<string, Group>();
  const calls = blocks.flatMap(({ record, block }) => block.kind === "toolcall" && block.outcome
    ? [{ record, outcome: block.outcome }] : []).sort((a, b) => a.record.sequence - b.record.sequence);
  for (const { record, outcome } of calls) {
    for (const [resource, report] of readReports(outcome, record.sessionId)) {
      const { sessionId, kind, id } = resource.ref;
      const key = JSON.stringify([sessionId, kind, id]);
      let group = groups.get(key);
      if (!group) {
        group = { resource, chains: [], byLocation: new Map() };
        groups.set(key, group);
      }
      const from = report.before?.location;
      const to = report.after?.location;
      const location = from ?? to!;
      let chain = group.byLocation.get(location);
      if (!chain) {
        chain = { reports: [], conflicted: false };
        group.chains.push(chain);
      }
      chain.reports.push(report);
      if (from !== undefined && to !== undefined && from !== to) {
        group.byLocation.delete(from);
        const existing = group.byLocation.get(to);
        if (existing && existing.reports.at(-1)?.after !== null) chain.conflicted = existing.conflicted = true;
      }
      group.byLocation.set(to ?? location, chain);
    }
  }
  const summary: { groups: TurnResourceChanges[]; added: number; removed: number; files: number; partial: boolean } =
    { groups: [], added: 0, removed: 0, files: 0, partial: false };
  for (const group of groups.values()) {
    const files = group.chains.flatMap(chain => {
      const file = summarize(chain);
      if (!file) return [];
      summary.files++;
      if (file.net) { summary.added += file.net.added; summary.removed += file.net.removed; }
      else summary.partial = true;
      return [file];
    });
    if (files.length) summary.groups.push({ resource: group.resource, files });
  }
  return summary.files ? summary : null;
}
