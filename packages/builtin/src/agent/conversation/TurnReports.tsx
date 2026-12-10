import { CalendarClock, Send } from "lucide-react";
import { useI18n, useRendererResources } from "@asterism-app/sdk/renderer";
import { cn } from "@asterism-app/sdk/ui";
import { turnMetricMessages as messages } from "../../messages/turn-metrics";
import { TurnReportPopover, TurnReportRow } from "./TurnReportPopover";
import type { TurnScheduled, TurnSent } from "./turn-reports";
import shared from "../../shared/shared.module.css";
import styles from "./blocks.module.css";

const messageExcerptLimit = 60;

export function TurnSentButton({ reports }: { reports: readonly TurnSent[] }) {
  const i18n = useI18n();
  const resources = useRendererResources();
  const title = i18n.text(messages.sent);
  const count = i18n.formatMessage(messages.sentCount, { count: reports.length });
  return <TurnReportPopover title={title} count={count} total={reports.length} icon={<Send aria-hidden />}
    summary={i18n.formatMessage(messages.reportSummary, { title, count })}>
    {openItem => <ul className={shared.stackXs}>
      {reports.map(({ resource, recipient, messageId, partial, preview }, index) => <li key={index}>
        <TurnReportRow icon={resources.get(resource.ref.kind).icon} title={recipient ?? resource.title}
          detail={preview ? ("text" in preview ? preview.text : i18n.formatMessage(messages.sentAttachments, { count: preview.attachments }))
            : messageId ? i18n.formatMessage(messages.sentMessage, { id: messageId }) : undefined}
          detailLimit={messageExcerptLimit}
          trailing={partial && <span className={styles.reportWarningTag}>{i18n.text(messages.sentPartial)}</span>}
          onOpen={options => openItem(resource.ref, "", options)} />
      </li>)}
    </ul>}
  </TurnReportPopover>;
}

export function TurnScheduledButton({ reports }: { reports: readonly TurnScheduled[] }) {
  const i18n = useI18n();
  const resources = useRendererResources();
  const title = i18n.text(messages.scheduled);
  const count = i18n.formatMessage(messages.scheduledCount, { count: reports.length });
  return <TurnReportPopover title={title} count={count} total={reports.length} icon={<CalendarClock aria-hidden />}
    summary={i18n.formatMessage(messages.reportSummary, { title, count })}>
    {openItem => <ul className={shared.stackXs}>
      {reports.map(({ resource, nextAt, message }, index) => <li key={index}>
        <TurnReportRow icon={resources.get(resource.ref.kind).icon} title={resource.title} detail={message} detailLimit={messageExcerptLimit}
          trailing={<time dateTime={new Date(nextAt).toISOString()} className={cn("type-caption", shared.tabular, styles.reportTimestamp)}>
            {i18n.formatDate(nextAt, { dateStyle: "medium", timeStyle: "short" })}
          </time>}
          onOpen={options => openItem(resource.ref, "", options)} />
      </li>)}
    </ul>}
  </TurnReportPopover>;
}
