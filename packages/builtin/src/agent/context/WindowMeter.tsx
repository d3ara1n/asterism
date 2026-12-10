import { motion } from "motion/react";
import { useI18n } from "@asterism-app/sdk/renderer";
import { formatCount, cn } from "@asterism-app/sdk/ui";
import { contextMessages as messages } from "../../messages/context";
import { compressionReserve } from "../context-budget";
import { ease, percent, stripes, Swatch } from "../panel-kit";
import shared from "../../shared/shared.module.css";
import styles from "./context.module.css";

/** Window occupancy: used capacity comes from reported input; free space and the compression reserve require a known window. `fill` colors the used segment and its swatch. */
export function WindowMeter({ input, window, fill = styles.meterFillDefault }: { input: number; window: number | null; fill?: string }) {
  const i18n = useI18n();
  const reserve = window ? Math.min(compressionReserve(window), window) : 0;
  const used = window ? Math.min(input, window) : input;
  const free = window ? Math.max(window - reserve - used, 0) : 0;
  const share = (value: number) => window ? `${value / window * 100}%` : "0%";
  const legend = [
    { key: "used", label: messages.used, value: input, swatch: <Swatch className={fill} /> },
    ...window ? [
      { key: "free", label: messages.free, value: free, swatch: <Swatch className={styles.swatchFree} /> },
      { key: "reserve", label: messages.reserve, value: reserve, swatch: <Swatch className={styles.swatchReserve} style={stripes} /> },
    ] : [],
  ];
  return <div className={styles.meter}>
    {window && <div role="img" aria-label={`${i18n.text(messages.used)} ${percent(i18n, input, window)}`}
      className={styles.meterTrack}>
      <motion.div className={cn(styles.meterUsed, fill)} initial={{ width: 0 }} animate={{ width: share(used) }}
        transition={{ duration: 0.6, ease }} />
      <div className={styles.meterFree} />
      <div className={styles.meterReserve} style={{ ...stripes, width: share(reserve) }} />
    </div>}
    <ul className={styles.meterLegend}>{legend.map(item => <li key={item.key} className={cn("type-caption", shared.row)}>
      {item.swatch}<span className={styles.meterLegendLabel}>{i18n.text(item.label)}</span>
      <span className={shared.tabular}>{formatCount(item.value)}</span>
    </li>)}</ul>
  </div>;
}
