import { thinkingLevels, type ThinkingLevel } from "@asterism-app/sdk/contracts";
import { useI18n } from "@asterism-app/sdk/renderer";
import { thinkingLabels, cn } from "@asterism-app/sdk/ui";
import { configurationMessages } from "../messages/configuration";
import shared from "../shared/shared.module.css";
import styles from "./models.module.css";

/** The full standard scale with supported levels filled; unsupported levels stay visible so gaps in the scale read at a glance. */
export function ThinkingLevelChips({ supported }: { supported: readonly ThinkingLevel[] }) {
  const i18n = useI18n();
  return <ul className={styles.chipList}>{thinkingLevels.map(level => {
    const on = supported.includes(level);
    return <li key={level} className={cn("type-caption", styles.chip,
      on ? styles.chipSupported : [styles.chipUnsupported, styles.chipStruck])}>
      {i18n.text(thinkingLabels[level])}
      {!on && <span className={shared.srOnly}> · {i18n.text(configurationMessages.unsupported)}</span>}
    </li>;
  })}</ul>;
}

/** Ascending steps over the model's reasoning levels, filled through the selected one; null draws dashed steps for the provider default. */
export function ThinkingMeter({ levels, value }: { levels: readonly ThinkingLevel[]; value: ThinkingLevel | null }) {
  const steps: readonly ThinkingLevel[] = levels.filter(level => level !== "off");
  if (!steps.length) return null;
  const index = value === null ? -1 : steps.indexOf(value);
  return <span aria-hidden="true" className={styles.meter}>{steps.map((level, step) =>
    <span key={level} style={{ height: `${30 + 70 * (step + 1) / steps.length}%` }} className={cn(styles.meterStep,
      value === null ? styles.meterStepDefault
        : step <= index ? styles.meterStepActive : styles.meterStepInactive)} />)}
  </span>;
}
