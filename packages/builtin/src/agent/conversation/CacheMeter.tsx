import { motion } from "motion/react";
import { useI18n } from "@asterism-app/sdk/renderer";
import { cn } from "@asterism-app/ui/utils";
import { diagnosticMessages } from "../../messages/diagnostics";
import { ease, percent } from "../panel-kit";

/** Segment colors, shared with the swatches beside the matching usage labels. */
export const cacheFills = { cacheRead: "bg-chart-1", cacheWrite: "bg-chart-6" } as const;

/** Input composition: the track is total input, colored segments are cache reads and, when reported, cache writes; the remaining track is uncached input. */
export function CacheMeter({ read, write, input }: { read: number; write: number | null; input: number }) {
  const i18n = useI18n();
  const segments: { key: keyof typeof cacheFills; value: number }[] = [
    { key: "cacheRead", value: read },
    ...write === null ? [] : [{ key: "cacheWrite" as const, value: write }],
  ];
  const label = segments.map(segment => `${i18n.text(diagnosticMessages[segment.key])} ${percent(i18n, segment.value, input, 1)}`).join(" · ");
  return <div role="img" aria-label={label} className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted ring-1 ring-border ring-inset">
    {segments.map(segment => <motion.div key={segment.key} className={cn("h-full shrink-0", cacheFills[segment.key])}
      initial={{ width: 0 }} animate={{ width: input > 0 ? `${Math.min(segment.value / input, 1) * 100}%` : 0 }}
      transition={{ duration: 0.6, ease }} />)}
  </div>;
}
