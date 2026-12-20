import { errorMessage } from "@asterism-app/sdk/contracts";
import { useI18n } from "@asterism-app/sdk/renderer";
import { useContext, useMemo, useState } from "react";
import { markdownMessages } from "../messages/markdown";
import { TooltipHint } from "../tooltip-hint";
import { StatusIcon } from "../ui/status";
import { BlockFrame, FramedCode } from "./code";
import { blockComponents } from "./options";
import { MarkdownDocumentContext } from "./presentation";

export function Diagram({ content, status }: { content: string; status?: "streaming" | "complete" | "incomplete" }) {
  if (status === "streaming") return <FramedCode language="mermaid"><code>{content}</code></FramedCode>;
  // An error belongs to this source only. Editing it starts a fresh preview.
  return <DiagramPreview key={content} content={content} />;
}

function DiagramPreview({ content }: { content: string }) {
  const document = useContext(MarkdownDocumentContext);
  const i18n = useI18n();
  const [state, setState] = useState<"pending" | "ready" | { error: string }>("pending");
  const options = useMemo(() => ({
    links: false, images: false, zoom: document ? false : "auto",
    onRender: () => setState("ready"),
    onError: (error: unknown) => setState({ error: errorMessage(error, "") }),
  }), [document]);

  if (typeof state === "object") {
    const detail = !document && state.error;
    const warning = <TooltipHint content={detail && <span className="font-mono">{detail}</span>}>
      <span tabIndex={detail ? 0 : undefined} className="inline-flex min-w-0 items-center gap-1.5">
        <StatusIcon tone="warning" className="size-3 shrink-0" />
        <span className="truncate">{i18n.text(markdownMessages.markdownDiagramFailed)}</span>
      </span>
    </TooltipHint>;
    return <BlockFrame label="mermaid" status={warning}>
      <blockComponents.Pre language="mermaid"><code>{content}</code></blockComponents.Pre>
    </BlockFrame>;
  }
  return <BlockFrame label="mermaid">
    <blockComponents.pele content={content} options={options} data-render-pending={document && state === "pending" ? "" : undefined} />
  </BlockFrame>;
}
