import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { useI18n } from "@asterism-app/sdk/renderer";
import { Badge, Separator, StatusText, cn } from "@asterism-app/sdk/ui";
import { questionMessages as messages } from "../messages/questions";
import type { SummaryRow } from "./summary";
import styles from "./questions.module.css";

import sharedStyles from "../shared/shared.module.css";
/** Read-only receipt shared by the review page and final result; the answer UI becomes the same structure in place after submission. */
export function AnswerSummary({ rows, message, action }: {
  rows: SummaryRow[]; message?: string; action?(index: number): ReactNode;
}) {
  const i18n = useI18n();
  return <div className={sharedStyles.toolStackSpacious}>
    {rows.map((row, index) => <div key={row.id} className={sharedStyles.toolStackSpacious}>
      {index > 0 && <Separator />}
      <div className={sharedStyles.stackSm}>
        <div className={styles.summaryQuestionRow}>
          <p className={cn("type-label", styles.summaryQuestion)}>{rows.length > 1 && `${index + 1}. `}{row.question}</p>
          {action?.(index)}
        </div>
        {row.status === "skipped" ? <StatusText tone="neutral">{i18n.text(messages.skipped)}</StatusText>
          : row.status === "pending" ? <StatusText tone="warning">{i18n.text(messages.pending)}</StatusText>
          : <div className={cn("type-body", sharedStyles.stackXs)}>
            {row.selected.map(option => <p key={option.id} className={styles.summaryOption}>
              <Check size={14} aria-hidden="true" className={styles.summaryCheck} />
              <span className={sharedStyles.minW0}>{option.label}</span>
              {option.recommended && <Badge variant="secondary">{i18n.text(messages.recommended)}</Badge>}
            </p>)}
            {row.text && (row.type === "text"
              ? <p className={sharedStyles.preWrap}>{row.text}</p>
              : <div className={styles.summaryCustomRow}>
                <Check size={14} aria-hidden="true" className={styles.summaryCheck} />
                <div className={styles.summaryCustomBody}>
                  <p className="type-caption">{i18n.text(messages.custom)}</p>
                  <p className={sharedStyles.preWrap}>{row.text}</p>
                </div>
              </div>)}
            {row.comment && <p className={styles.summaryComment}>{row.comment}</p>}
          </div>}
        {row.status === "answered" && row.others.length > 0 && <p className={cn("type-caption", styles.wrapWord)}>
          {i18n.text(messages.notChosen)}: {row.others.map((option, index) => <span key={option.id}>
            {index > 0 && " · "}{option.label}{option.recommended && ` (${i18n.text(messages.recommended)})`}
          </span>)}
        </p>}
      </div>
    </div>)}
    {message && <>
      <Separator />
      <div className={cn("type-body", sharedStyles.stackXs)}>
        <p className="type-label">{i18n.text(messages.message)}</p>
        <p className={sharedStyles.preWrap}>{message}</p>
      </div>
    </>}
  </div>;
}
