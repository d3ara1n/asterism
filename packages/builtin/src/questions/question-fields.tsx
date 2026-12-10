import { useId } from "react";
import { Info } from "lucide-react";
import { useI18n } from "@asterism-app/sdk/renderer";
import { Button, Badge, Checkbox, RadioGroup, RadioGroupItem, Textarea, Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet, FieldTitle, ScrollArea, Popover, PopoverContent, PopoverTrigger, Markdown, cn } from "@asterism-app/sdk/ui";
import { questionMessages as messages } from "../messages/questions";
import type { Question } from "./contract";
import type { AnswerDraft } from "./drafts";
import styles from "./questions.module.css";

import shared from "../shared/shared.module.css";
/** Option details are read in a popover; its trigger is inside the option label and stops propagation so clicking does not change selection. */
function OptionDetail({ label, detail }: { label: string; detail: string }) {
  const i18n = useI18n();
  return <Popover>
    <PopoverTrigger asChild>
      <Button type="button" variant="ghost" size="icon-xs" className={styles.detailTrigger}
        aria-label={i18n.formatMessage(messages.detail, { option: label })} onClick={event => event.stopPropagation()}>
        <Info />
      </Button>
    </PopoverTrigger>
    <PopoverContent align="start" collisionPadding={8} aria-label={label}
      className={styles.detailPopover}>
      <ScrollArea className={styles.detailScroll}
        viewportClassName={styles.detailViewport} contentClassName={styles.detailContent}>
        <p className={cn("type-label", styles.wrapWord)}>{label}</p>
        <Markdown>{detail}</Markdown>
      </ScrollArea>
    </PopoverContent>
  </Popover>;
}

/** Options are choice rows: the waiting sheet already carries the edge, so rows separate by fill and the checked control. */
export function QuestionFields({ question, value, update, invalid }: {
  question: Question; value: AnswerDraft; update(value: AnswerDraft): void; invalid: boolean;
}) {
  const i18n = useI18n();
  const id = useId();
  const patch = (next: Partial<AnswerDraft>) => update({ ...value, skipped: false, ...next });
  const control = (index: number, option: { id: string; description?: string }) => question.type === "single"
    ? <RadioGroupItem id={`${id}-${index}`} value={`option:${option.id}`} aria-describedby={option.description ? `${id}-description-${index}` : undefined} />
    : <Checkbox id={`${id}-${index}`} checked={value.selected.includes(option.id)} aria-invalid={invalid}
      aria-describedby={[option.description ? `${id}-description-${index}` : "", invalid ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined}
      onCheckedChange={checked => patch({ selected: checked === true ? [...value.selected, option.id] : value.selected.filter(item => item !== option.id) })} />;
  const options = question.type === "text" ? null : <>
    {question.options.map((option, index) => <FieldLabel key={option.id} htmlFor={`${id}-${index}`}>
      <Field orientation="horizontal">
        {control(index, option)}
        <FieldContent>
          <FieldTitle className={styles.optionTitle}>{option.label}
            {question.recommendation?.optionId === option.id && <Badge variant="secondary">{i18n.text(messages.recommended)}</Badge>}
            {option.detail && <OptionDetail label={option.label} detail={option.detail} />}
          </FieldTitle>
          {option.description && <FieldDescription id={`${id}-description-${index}`}>{option.description}</FieldDescription>}
          {question.recommendation?.optionId === option.id && <FieldDescription>{question.recommendation.reason}</FieldDescription>}
        </FieldContent>
      </Field>
    </FieldLabel>)}
    {/* The custom answer holds its own text field, so its row is a div rather than the control's label. */}
    <FieldLabel asChild><div>
      <Field orientation="horizontal" className={styles.customField}>
        {question.type === "single"
          ? <RadioGroupItem id={`${id}-custom-choice`} value="custom" className={styles.customControl} aria-label={i18n.text(messages.custom)}
            aria-invalid={invalid && value.custom} aria-describedby={invalid && value.custom ? `${id}-error` : undefined} />
          : <Checkbox id={`${id}-custom-choice`} checked={value.custom} className={styles.customControl} aria-label={i18n.text(messages.custom)}
            aria-invalid={invalid && value.custom} aria-describedby={invalid && value.custom ? `${id}-error` : undefined}
            onCheckedChange={checked => patch({ custom: checked === true })} />}
        <Textarea rows={1} className={cn("input-embedded", styles.customInput)} value={value.text}
          aria-label={i18n.text(messages.custom)} placeholder={i18n.text(messages.customPlaceholder)}
          aria-invalid={invalid && value.custom} aria-describedby={invalid && value.custom ? `${id}-error` : undefined}
          onChange={event => patch({ text: event.target.value, custom: true })}
          onKeyDown={event => {
            // Arrow keys used while editing text move the caret instead of triggering radio-group keyboard navigation.
            if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) event.stopPropagation();
          }} />
      </Field>
    </div></FieldLabel>
  </>;
  const choiceFields = question.type === "single" ? <RadioGroup className="choice-rows"
    aria-labelledby={`${id}-title`} aria-describedby={invalid ? `${id}-error` : undefined} aria-invalid={invalid}
    value={value.custom ? "custom" : value.selected[0] ? `option:${value.selected[0]}` : ""}
    onValueChange={selected => patch(selected === "custom" ? { custom: true } : { custom: false, selected: [selected.slice(7)] })}>
    {options}
  </RadioGroup> : options && <FieldGroup data-slot="checkbox-group" role="group" className="choice-rows" aria-labelledby={`${id}-title`}>{options}</FieldGroup>;
  return <FieldSet className={styles.questionFieldSet}>
    <FieldLegend id={`${id}-title`} className={cn("type-section", styles.questionLegend)}>{question.question}</FieldLegend>
    <p className="type-caption">{i18n.text(messages[question.type])} · {i18n.text(question.required ? messages.required : messages.optional)}</p>
    {question.context && <Markdown>{question.context}</Markdown>}
    {value.skipped ? <div className={styles.skippedBox}>
      <p className={cn("type-body", shared.muted)}>{i18n.text(messages.skipped)}</p>
      <Button type="button" variant="outline" size="sm" onClick={() => patch({ skipped: false })}>{i18n.text(messages.resume)}</Button>
    </div> : <>
      <div className={shared.toolStackSpacious}>
        {choiceFields}
        {question.type === "text" && <Field>
          <FieldLabel htmlFor={`${id}-text`}>{i18n.text(messages.text)}</FieldLabel>
          <Textarea id={`${id}-text`} value={value.text} rows={3} aria-invalid={invalid}
            aria-describedby={invalid ? `${id}-error` : undefined} onChange={event => patch({ text: event.target.value })} />
        </Field>}
      </div>
      {invalid && <FieldError id={`${id}-error`}>{i18n.text(messages.invalid)}</FieldError>}
    </>}
  </FieldSet>;
}
