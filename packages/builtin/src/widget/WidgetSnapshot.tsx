import { useLayoutEffect, useRef, useState } from "react";
import { useI18n } from "@asterism-app/sdk/renderer";
import { Alert, AlertDescription, StatusText } from "@asterism-app/sdk/ui";
import { widgetMessages as messages } from "../messages/widget";
import { renderWidgetSnapshot } from "./snapshot";
import styles from "./widget.module.css";

export function WidgetSnapshot({ code, sandboxUrl }: { code: string; sandboxUrl: string }) {
  const i18n = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const [result, setResult] = useState<{ image: string } | { error: string | null } | null>(null);
  useLayoutEffect(() => {
    const container = ref.current!;
    let width = 0;
    let job: AbortController | undefined;
    const measure = () => {
      // Layout width excludes the share dialog's preview zoom.
      if (container.clientWidth === width) return;
      width = container.clientWidth;
      job?.abort();
      setResult(null);
      if (!width) return;
      job = new AbortController();
      const { signal } = job;
      void renderWidgetSnapshot(container, sandboxUrl, code, signal).then(
        image => { if (!signal.aborted) setResult({ image }); },
        error => {
          if (signal.aborted) return;
          console.error("Widget snapshot failed.", error);
          setResult({ error: error instanceof Error ? error.message : null });
        },
      );
    };
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    measure();
    return () => { observer.disconnect(); job?.abort(); };
  }, [code, sandboxUrl]);

  return <div ref={ref} className={styles.inlineShell} data-render-pending={result ? undefined : ""}>
    {!result ? <StatusText tone="progress">{i18n.text(messages.rendering)}</StatusText>
      : "image" in result ? <img className={styles.snapshot} src={result.image} alt={i18n.text(messages.title)} />
      : <Alert variant="destructive"><AlertDescription>
        {i18n.text(messages.failed)} {result.error}
      </AlertDescription></Alert>}
  </div>;
}
