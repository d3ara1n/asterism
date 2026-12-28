import { useId, useRef } from "react";
import { useInView } from "motion/react";
import { useI18n } from "@asterism-app/sdk/renderer";
import { Field, FieldLabel, FieldTitle, RadioGroup, RadioGroupItem, cn } from "@asterism-app/sdk/ui";
import { ExecutionLight, LatestOutput } from "../agent/conversation/ExecutionLight";
import composer from "../agent/conversation/composer.module.css";
import shared from "../shared/shared.module.css";
import { executionIndicators, settingsMessages as messages, type ExecutionIndicator } from "./contract";
import styles from "./settings.module.css";

function IndicatorPreview({ kind }: { kind: ExecutionIndicator }) {
  const preview = useRef<HTMLDivElement>(null);
  const visible = useInView(preview);
  const light = visible && <ExecutionLight kind={kind} />;
  return <div ref={preview} aria-hidden className={styles.preview}>
    <div className={styles.lines} />
    <LatestOutput>{kind !== "composer" && light}</LatestOutput>
    <div className={cn(composer.tray, styles.tray)}>
      {kind === "composer" && light}
      <div className={cn(composer.editorSheet, styles.editor)} />
    </div>
  </div>;
}

export function ExecutionIndicatorChoices({ value, onChange, disabled }: {
  value: ExecutionIndicator; onChange(value: ExecutionIndicator): void; disabled: boolean;
}) {
  const id = useId();
  const i18n = useI18n();
  return <section className={cn(shared.toolStack, styles.indicators)}>
    <h3 id={id} className="type-section">{i18n.text(messages.executionIndicator)}</h3>
    <p id={`${id}-hint`} className="type-caption">{i18n.text(messages.executionIndicatorHint)}</p>
    <RadioGroup aria-labelledby={id} aria-describedby={`${id}-hint`} value={value} disabled={disabled}
      onValueChange={next => onChange(next as ExecutionIndicator)} className={styles.choices}>
      {executionIndicators.map(kind => <FieldLabel key={kind} htmlFor={`${id}-${kind}`}>
        <Field orientation="horizontal" className={styles.choice}>
          <IndicatorPreview kind={kind} />
          <RadioGroupItem id={`${id}-${kind}`} value={kind} />
          <FieldTitle>{i18n.text(messages[kind])}</FieldTitle>
        </Field>
      </FieldLabel>)}
    </RadioGroup>
  </section>;
}
