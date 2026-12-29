import { ArrowLeft, FileText, MessagesSquare } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n, type I18n } from "@asterism-app/sdk/renderer";
import type { UiMessage, Usage, CostIssue } from "@asterism-app/sdk/contracts";
import { Alert, AlertDescription, Badge, StatusBadge, type StatusTone, Button, commonMessages, ItemGroup, ItemSeparator, ListRow, Tabs, TabsContent, TabsList, TabsTrigger, ToggleGroup, ToggleGroupItem, JsonView, formatCount, cn } from "@asterism-app/sdk/ui";
import { diagnosticMessages as messages } from "../../messages/diagnostics";
import { ConversationTimeline } from "../conversation/ConversationTimeline";
import { savedTimelineBlock, type TimelineItem } from "../conversation/timeline";
import { PanelBody, percent, Section, Stat, Stats, SystemComposition } from "../panel-kit";
import { useDiagnostics, type PricedRequest } from "./use-diagnostics";
import type { DiagnosticScope } from "./history";
import type { DiagnosticOverview } from "./overview";
import { InputTrend } from "./InputTrend";
import { formatEstimate, formatMoney, formatPrice, formatQuantity, formatDuration } from "./format";
import { RequestPerformance, PerformanceOverview } from "./PerformanceMetrics";
import { requestTiming } from "./performance";
import shared from "../../shared/shared.module.css";
import styles from "./diagnostics.module.css";

const issueMessages: Record<CostIssue, UiMessage> = {
  quantity: messages.quantityMissing, price: messages.priceMissing, unit: messages.unitMismatch,
  tier: messages.tierUnknown, invalid: messages.invalidQuantity,
};
function requestState(request: PricedRequest): { label: UiMessage; tone: StatusTone } {
  const outcome = request.completion?.termination?.reason ?? requestTiming(request)?.outcome;
  if (outcome === "unknown") return { label: messages.unknown, tone: "neutral" };
  if (outcome === "cancelled") return { label: messages.cancelled, tone: "neutral" };
  if (outcome === "failed") return { label: messages.failed, tone: "error" };
  if (!request.completion) return { label: messages.noCompletion, tone: "neutral" };
  const { finishReason } = request.completion;
  const complete = finishReason !== null && ["stop", "tool-calls"].includes(finishReason)
    && request.blocks.every(({ block }) => block.complete)
    && (!request.blocks.length || request.blocks.at(-1)!.block.ordinal + 1 === request.blocks.length);
  return complete ? { label: messages.finished, tone: "success" } : { label: messages.incomplete, tone: "warning" };
}
const cacheRate = (i18n: I18n, usage: Usage | null) =>
  usage?.input != null && usage.cacheRead != null ? percent(i18n, usage.cacheRead, usage.input) : "—";

function RequestInput({ input, delta }: { input: number; delta: string | undefined }) {
  const i18n = useI18n();
  return <span className={cn("type-caption", shared.rowSm, shared.tabular)}>
    <span className={shared.srOnly}>{i18n.text(messages.input)}</span>
    <span className={shared.foreground}>{formatCount(input)}</span>
    {delta && <>
      <span aria-hidden="true" className={shared.muted}>({delta})</span>
      <span className={shared.srOnly}>{i18n.formatMessage(messages.trendDelta, { delta })}</span>
    </>}
  </span>;
}

function RequestDetails({ request, inputDelta, onBack }: { request: PricedRequest; inputDelta: string | undefined; onBack(): void }) {
  const i18n = useI18n();
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => { back.current?.focus({ preventScroll: true }); }, []);
  const usage = request.completion?.usage ?? null;
  const estimate = request.estimate;
  const status = requestState(request);
  let pricingLabel = i18n.text(messages.basePrice);
  if (!request.configuredModel?.cost) pricingLabel = i18n.text(messages.priceMissing);
  else if (estimate.lines.some(line => line.issue === "tier")) pricingLabel = i18n.text(messages.tierUnknown);
  else if (estimate.fromInputTokens !== null) pricingLabel = i18n.formatMessage(messages.tier, { count: formatCount(estimate.fromInputTokens) });
  const content: TimelineItem[] = [];
  if (request.relatedInput) content.push({ kind: "message", ...request.relatedInput });
  content.push(...request.blocks.map(({ record, block }) => savedTimelineBlock(record, block)));
  if (request.checkpoint) content.push({ kind: "checkpoint", id: request.id, checkpoint: request.checkpoint });
  const [contentView, setContentView] = useState<"rendered" | "raw">("rendered");
  const raw = useMemo(() => request.kind === "pruning"
    ? { input: request.relatedInput, reasons: request.reasons, tokensBefore: request.tokensBefore, completion: request.completion }
    : request.kind === "compaction"
      ? { input: request.relatedInput, checkpoint: request.checkpoint, tokensBefore: request.tokensBefore, completion: request.completion }
      : { input: request.relatedInput, blocks: request.blocks.map(({ record, block }) => ({ record: record.id, block })) }, [request]);
  const pruningEntries = request.reasons ? Object.entries(request.reasons) : null;
  const hasContent = content.length > 0 || pruningEntries !== null;
  const metadata: [UiMessage, string][] = [
    [messages.model, request.model],
    [messages.recordedAt, i18n.formatDate(Date.parse(request.createdAt), { dateStyle: "short", timeStyle: "medium" })],
  ];
  if (request.completion) metadata.push([messages.finishReason, [request.completion.finishReason, request.completion.rawFinishReason].filter(Boolean).join(" / ")]);
  if (request.responseId) metadata.push([messages.responseId, request.responseId]);
  if (request.requestParentId) metadata.push([messages.requestParent, request.requestParentId]);
  if (request.sent?.checkpointId) metadata.push([messages.checkpoint, typeof request.sent.checkpointId === "string" ? request.sent.checkpointId : i18n.text(messages.unknown)]);
  if (request.completion?.providerResponseId) metadata.push([messages.providerResponseId, request.completion.providerResponseId]);
  const count = (value: number | null | undefined) => value == null ? "—" : formatCount(value);
  return <>
    <div className={styles.detailHeader}>
      <Button ref={back} variant="ghost" size="sm" className={styles.backButton} onClick={onBack}><ArrowLeft />{i18n.text(messages.back)}</Button>
      <div className={styles.detailHeadingGroup}>
        <h4 className={cn("type-section", shared.breakAll)}>{request.configuredModel?.name ?? request.model}</h4>
        <div className={styles.badgeRow}>
          <Badge variant="outline">{i18n.text(request.kind === "response" ? messages.conversation : messages[request.kind])}</Badge>
          <StatusBadge tone={status.tone}>{i18n.text(status.label)}</StatusBadge>
          {!request.onTimeline && <Badge variant="outline">{i18n.text(messages.otherBranch)}</Badge>}
        </div>
      </div>
      <dl className={styles.metaList}>{metadata.map(([label, value]) => <div key={label.id}>
        <dt className="type-caption">{i18n.text(label)}</dt><dd className={cn("type-caption", shared.breakAll, styles.metaValue)}>{value}</dd>
      </div>)}</dl>
    </div>
    <Section title={i18n.text(messages.usage)}>
      <Stats columns={3}>
        <Stat label={i18n.text(messages.input)} value={count(usage?.input)}
          caption={inputDelta && i18n.formatMessage(messages.trendDelta, { delta: inputDelta })} />
        <Stat label={i18n.text(messages.output)} value={count(usage?.output)} />
        <Stat label={i18n.text(messages.cacheHit)} value={cacheRate(i18n, usage)} />
        <Stat label={i18n.text(messages.cacheRead)} value={count(usage?.cacheRead)} />
        <Stat label={i18n.text(messages.cacheWrite)} value={count(usage?.cacheWrite)} />
        <Stat label={i18n.text(messages.reasoning)} value={count(usage?.reasoning)} />
      </Stats>
    </Section>
    <RequestPerformance request={request} />
    {request.kind === "response" && <SystemComposition diagnostics={request.sent} />}
    <Section title={i18n.text(messages.pricing)} aside={formatEstimate(i18n, estimate.amount, estimate.status === "partial")}>
      <ul className={styles.pricingList}>{estimate.lines.map(line => <li key={`${line.modality}/${line.item}`} className={styles.pricingItem}>
        <div className={shared.between}><span className="type-body">{i18n.text(messages[line.item])}</span>
          <span className={cn("type-body", shared.tabular)}>{line.amount === null ? "—" : formatMoney(i18n, line.amount)}</span></div>
        <p className={cn("type-caption", shared.tabular)}>{line.quantity === null ? "—" : formatQuantity(i18n, line.quantity, line.unit)} {line.unit === "token" ? "toks" : i18n.text(messages[line.unit])}
          {line.price && <> · {formatPrice(i18n, line.price)}</>}</p>
        {line.issue && <p className="type-caption">{i18n.text(issueMessages[line.issue])}</p>}
      </li>)}</ul>
      <div className={styles.noteStack}>
        <p className="type-caption">{pricingLabel}</p>
        {request.inputHasFiles !== false && <p className="type-caption">{i18n.text(messages.inputNotText)}</p>}
        {!estimate.lines.some(line => line.item === "reasoning") && <p className="type-caption">{i18n.text(messages.reasoningIncluded)}</p>}
      </div>
    </Section>
    <Section title={i18n.text(messages.contents)} aside={hasContent && <ToggleGroup type="single" variant="segmented" size="sm"
      value={contentView} onValueChange={value => { if (value === "rendered" || value === "raw") setContentView(value); }} aria-label={i18n.text(messages.contentView)}>
      <ToggleGroupItem value="rendered" className={cn("type-caption", styles.viewToggleItem)}>{i18n.text(messages.contentRendered)}</ToggleGroupItem>
      <ToggleGroupItem value="raw" className={cn("type-caption", styles.viewToggleItem)}>{i18n.text(messages.contentRaw)}</ToggleGroupItem>
    </ToggleGroup>}>
      {!hasContent ? <p className="type-caption">{i18n.text(messages.noContent)}</p>
        : contentView === "raw" ? <JsonView scrollable={false} className={styles.selectable} value={raw} />
        : <div className={styles.timelineWrap}>
          {content.length > 0 && <ConversationTimeline items={content} />}
          {pruningEntries && (pruningEntries.length === 0
            ? <p className="type-caption">{i18n.text(messages.pruningEmpty)}</p>
            : <dl className={styles.pruningList}>{pruningEntries.map(([id, reason]) => <div key={id} className={styles.pruningItem}>
              <dt className={cn("type-caption", shared.mono, shared.breakAll)} translate="no">{id}</dt>
              <dd className={cn("type-body", styles.selectable)}>{reason}</dd>
            </div>)}</dl>)}
        </div>}
    </Section>
  </>;
}

function Headroom({ headroom }: { headroom: DiagnosticOverview["headroom"] }) {
  const i18n = useI18n();
  if (headroom === null) return null;
  const label = i18n.text(messages.headroom);
  if (headroom === "updated") return <Stat label={label} value="—" caption={i18n.text(messages.headroomUpdated)} />;
  if (headroom === "unknown") return <Stat label={label} value="—" caption={i18n.text(messages.headroomUnknown)} />;
  return <Stat label={label} value={headroom.remaining > 0 ? formatCount(headroom.remaining) : i18n.text(messages.headroomOver)}
    caption={i18n.formatMessage(messages.headroomCaption, { threshold: formatCount(headroom.threshold) })} />;
}

function Overview({ data, scope }: { data: ReturnType<typeof useDiagnostics>; scope: DiagnosticScope }) {
  const i18n = useI18n();
  const { cache, trend, maintenance, headroom } = data.overview;
  const path = scope === "timeline";
  return <>
    <Section title={i18n.text(messages.overview)}>
      <Stats>
        <Stat label={i18n.text(messages.referenceCost)}
          value={formatEstimate(i18n, data.total.amount, data.total.incomplete > 0 || data.unreadable > 0)} />
        <Stat label={i18n.text(messages.requests)} value={i18n.formatNumber(data.requests.length)} />
        <Stat label={i18n.text(messages.cacheHit)} value={cache ? percent(i18n, cache.read, cache.input) : "—"}
          caption={cache ? i18n.formatMessage(messages.cacheHitCaption, { read: formatCount(cache.read), input: formatCount(cache.input) }) : undefined} />
        {path ? <Headroom headroom={headroom} />
          : <Stat label={i18n.text(messages.maintenanceCount)} value={i18n.formatNumber(maintenance.length)} />}
      </Stats>
      <div className={styles.noteStack}>
        <p className="type-caption">{i18n.text(messages.currentPrices)}</p>
        {data.total.incomplete > 0 && <p className="type-caption">{i18n.formatMessage(messages.incompleteCount, { count: data.total.incomplete })}</p>}
        {data.unreadable > 0 && <p className="type-caption">{i18n.formatMessage(messages.unreadable, { count: data.unreadable })}</p>}
      </div>
    </Section>
    <PerformanceOverview requests={data.requests} />
    {path && trend.length > 0 && <Section title={i18n.text(messages.trend)}>
      {trend.length > 1 ? <>
        <InputTrend points={trend} maintenance={maintenance} threshold={typeof headroom === "object" && headroom ? headroom.threshold : null} />
        <p className="type-caption">{i18n.text(messages.trendHint)}</p>
      </> : <p className="type-caption">{i18n.text(messages.trendSingle)}</p>}
    </Section>}
    {path && maintenance.length > 0 && <Section title={i18n.text(messages.maintenanceHistory)} aside={i18n.formatNumber(maintenance.length)}>
      <ul className={styles.maintenanceList}>{[...maintenance].reverse().map(entry => {
        const before = entry.tokensBefore === null ? "—" : formatCount(entry.tokensBefore);
        return <li key={entry.id} className={shared.between}>
          <span className={styles.maintenanceRow}>
            <span className="type-caption">{i18n.text(messages[entry.kind])}</span>
            <span className={cn("type-body", shared.tabular)}>{entry.after === null ? i18n.formatMessage(messages.maintenancePending, { before })
              : i18n.formatMessage(messages.maintenanceRow, { before, after: formatCount(entry.after) })}</span>
          </span>
          <span className={cn("type-caption", shared.shrink, shared.tabular)}>{i18n.formatDate(Date.parse(entry.createdAt), { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</span>
        </li>;
      })}</ul>
      <p className="type-caption">{i18n.text(messages.maintenanceHint)}</p>
    </Section>}
  </>;
}

const scopes = ["timeline", "session"] as const;

export function Diagnostics() {
  const i18n = useI18n();
  const [scope, setScope] = useState<DiagnosticScope>("timeline");
  const [selection, setSelection] = useState<string | null>(null);
  const listHeading = useRef<HTMLDivElement>(null);
  const restoreListFocus = useRef(false);
  const data = useDiagnostics(scope);
  const inputDeltas = useMemo(() => {
    const deltas = new Map<string, string>();
    if (scope === "timeline") {
      for (const point of data.overview.trend) {
        if (point.delta !== null) deltas.set(point.id, formatCount(point.delta, "exceptZero"));
      }
    }
    return deltas;
  }, [scope, data.overview.trend]);
  const selected = data.requests.find(request => request.id === selection);
  useEffect(() => {
    if (!selected && restoreListFocus.current) {
      restoreListFocus.current = false;
      listHeading.current?.focus({ preventScroll: true });
    }
  }, [selected]);
  const body = selected ? <RequestDetails request={selected} inputDelta={inputDeltas.get(selected.id)}
    onBack={() => { restoreListFocus.current = true; setSelection(null); }} /> : <>
    <div ref={listHeading} tabIndex={-1} className={styles.overviewStack}><Overview data={data} scope={scope} /></div>
    <Section title={i18n.text(messages.requests)}>
      {!data.requests.length ? <p className="type-caption">{i18n.text(messages.noRequests)}</p>
        : <ItemGroup className={styles.requestGroup}>{data.requests.map((request, index) => <div key={request.id}>
          {index > 0 && <ItemSeparator />}
          <ListRow className={styles.requestRow} buttonProps={{ className: styles.requestRowButton }} title={<span className={shared.breakAll}>{request.configuredModel?.name ?? request.model}</span>}
            description={<>{i18n.text(request.kind === "response" ? messages.conversation : messages[request.kind])} · {i18n.formatDate(Date.parse(request.createdAt), { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</>}
            media={request.kind !== "response" ? <FileText size={16} /> : <MessagesSquare size={16} />}
            trailing={<span className={styles.requestTrailing}>
              <span className={cn("type-caption", styles.requestEstimate, shared.tabular)}>{formatEstimate(i18n, request.estimate.amount, request.estimate.status === "partial")}</span>
              {request.completion?.usage?.input != null && <RequestInput input={request.completion.usage.input} delta={inputDeltas.get(request.id)} />}
              {requestTiming(request) && <span className={cn("type-caption", shared.tabular)}>{formatDuration(i18n, requestTiming(request)!.durationMs)}</span>}
            </span>}
            onOpen={() => setSelection(request.id)} />
        </div>)}</ItemGroup>}
    </Section>
  </>;
  return <Tabs className={styles.diagnosticsTabs} value={scope}
    onValueChange={value => { if (value === "timeline" || value === "session") { setScope(value); setSelection(null); } }}>
    <div className={styles.tabsHeader}>
      {data.error && <Alert variant="destructive" className={styles.errorAlert}><AlertDescription>{i18n.text(data.error)}
        {data.status === "error" && <Button variant="ghost" size="xs" onClick={data.retry}>{i18n.text(commonMessages.retry)}</Button>}
      </AlertDescription></Alert>}
      <TabsList className={styles.scopeTabsList} aria-label={i18n.text(messages.scope)}>
        {scopes.map(value => <TabsTrigger key={value} value={value}>
          {i18n.text(value === "timeline" ? messages.currentPath : messages.allBranches)}
        </TabsTrigger>)}
      </TabsList>
    </div>
    {scopes.map(value => <TabsContent key={value} value={value} className={shared.fillColumn}>
      {value === scope && <PanelBody key={selection ?? ""}>{data.hasData ? body
        : data.status === "loading" ? <p className="type-caption" role="status">{i18n.text(commonMessages.loading)}</p> : null}</PanelBody>}
    </TabsContent>)}
  </Tabs>;
}
