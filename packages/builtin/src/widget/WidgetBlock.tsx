import { memo } from "react";
import { IslandPanel, useI18n, useOptionalRendererIsland, useRendererApplication } from "@asterism-app/sdk/renderer";
import { StatusText, cn, type MarkdownCodeBlockProps } from "@asterism-app/sdk/ui";
import { LayoutPanelTop } from "lucide-react";
import { widgetMessages as messages } from "../messages/widget";
import { WidgetFrame } from "./WidgetFrame";
import { widgetContentHash } from "./theme";
import styles from "./widget.module.css";

/** Flush inline renderer for fenced `widget` blocks: hides raw source, renders on completion in an offline sandbox. */
export const WidgetBlock = memo(function WidgetBlock(props: MarkdownCodeBlockProps) {
  const i18n = useI18n();
  const app = useRendererApplication();
  const island = useOptionalRendererIsland();

  if (props.status === "incomplete") {
    return <div className={cn("type-caption", styles.placeholder)}>
      <LayoutPanelTop size={14} aria-hidden />
      <span>{i18n.text(messages.incomplete)}</span>
    </div>;
  }

  if (props.status === "streaming") {
    return <div className={styles.placeholder}>
      <StatusText tone="progress">{i18n.text(messages.rendering)}</StatusText>
    </div>;
  }

  const { code, document: documentMode } = props;
  if (!code.trim()) return null;

  if (!app.htmlPreview) {
    return <div className={cn("type-caption", styles.placeholder)}>
      <LayoutPanelTop size={14} aria-hidden />
      <span>{i18n.text(messages.desktopOnly)}</span>
    </div>;
  }

  if (documentMode) return <WidgetFrame code={code} mode="document" />;
  return <WidgetFrame code={code} mode="inline" onExpand={island ? origin => {
    void island.open({
      key: `widget:${widgetContentHash(code)}`,
      label: messages.title,
      icon: <LayoutPanelTop size={16} />,
      size: "content",
      origin,
      render: () => <IslandPanel title={i18n.text(messages.title)} layout="fill">
        <WidgetFrame code={code} mode="island" />
      </IslandPanel>,
    });
  } : undefined} />;
});
