import { useI18n, useRendererConfig } from "@asterism-app/sdk/renderer";
import { Brain } from "lucide-react";
import { memo, useEffect, useState } from "react";

import { cn, Spinner, StreamingPreview, Markdown } from "@asterism-app/sdk/ui";
import { thinkingMessages } from "../../messages/thinking";
import { BuiltinSettings } from "../../settings/contract";
import { Disclosure } from "./Disclosure";
import { formatElapsedTime } from "./elapsed-time";
import { useStreamingDisclosure } from "../../shared/use-streaming-disclosure";
import { generating, type TimelineItem } from "./timeline";
import { viewStateKeys } from "./view-state";
import { blockLine } from "./block-shell";
import { IconSwap } from "./IconSwap";
import shared from "../../shared/shared.module.css";
import styles from "./blocks.module.css";

type ThinkingNode = Extract<TimelineItem, { kind: "thinking" }>;

/** Shell expansion preferences are independent of the body's in-progress/final rendering. */
export function ThinkingBlock({ node }: { node: ThinkingNode }) {
  const streaming = generating(node);
  const preferences = useRendererConfig(BuiltinSettings);
  const disclosure = useStreamingDisclosure(viewStateKeys.disclosure, streaming ? "thinking" : null, node.text.length > 0, preferences);
  // Both live and formed blocks carry generation start and end times; no duration is fabricated when history has no timing.
  const startedAt = node.startedAt ?? null;
  const endedAt = node.endedAt ?? null;
  return <Disclosure {...disclosure} line={blockLine(node)}
    header={<ThinkingHeader streaming={streaming} startedAt={startedAt} endedAt={endedAt} />}>
    <ThinkingBody streaming={streaming} text={node.text} />
  </Disclosure>;
}

/** Timing refreshes are confined to the header so Markdown does not rerender every second. */
function ThinkingHeader({ streaming, startedAt, endedAt }: {
  streaming: boolean; startedAt: number | null; endedAt: number | null;
}) {
  const i18n = useI18n();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!streaming || startedAt === null) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [streaming, startedAt]);
  // Only generating blocks use the current time for timing; formed blocks interrupted before completion do not infer elapsed time.
  const end = endedAt ?? (streaming ? now : null);
  const duration = end === null ? null : formatElapsedTime(startedAt, end);
  return <>
    <IconSwap swapKey={streaming ? "spinner" : "brain"}>
      {streaming ? <Spinner className={styles.blockSpinner} /> : <Brain size={14} className={styles.blockIcon} />}
    </IconSwap>
    <span className={styles.thinkingTitle}>{streaming ? i18n.formatMessage(thinkingMessages.thinkingActive) : i18n.formatMessage(thinkingMessages.thinkingTitle)}</span>
    {duration && <span role="timer" aria-live="off" aria-label={i18n.formatMessage(thinkingMessages.thinkingElapsed, { duration: duration })} className={cn("type-caption", shared.tabular, styles.thinkingDuration)}>{duration}</span>}
  </>;
}

const ThinkingBody = memo(function ThinkingBody({ streaming, text }: { streaming: boolean; text: string }) {
  return <StreamingPreview active={streaming}><Markdown streaming={streaming}>{text}</Markdown></StreamingPreview>;
});
