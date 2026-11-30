import { useId, useRef, useState } from "react";
import { useRendererObject } from "@asterism-app/sdk/renderer";
import { builtin } from "@asterism-app/builtin-api/contracts";
import type { AgentComposerPanelProps } from "@asterism-app/builtin-api/renderer";
import { cn } from "@asterism-app/ui/utils";
import { ComposerDisclosureHeader } from "./ComposerDisclosureHeader";

const disclosureKey = builtin.name("agent.composer-panels");

export function ComposerPanel({ contributionId, id, title, icon, count, summary, children }: AgentComposerPanelProps & {
  contributionId: string;
}) {
  const { retained } = useRendererObject();
  const expanded = retained.get(disclosureKey, () => new Set<string>());
  const identity = JSON.stringify([contributionId, id]);
  const [open, setOpen] = useState(() => expanded.has(identity));
  const [visited, setVisited] = useState(open);
  const contentId = useId();
  const content = useRef<HTMLDivElement>(null);

  return <div className="surface-floating min-w-0 px-2">
    <ComposerDisclosureHeader title={title} icon={icon} count={count} summary={summary} open={open}
      contentId={contentId} onClick={event => {
        if (open) {
          if (content.current?.contains(document.activeElement)) event.currentTarget.focus({ preventScroll: true });
          expanded.delete(identity);
        } else {
          expanded.add(identity);
          setVisited(true);
        }
        setOpen(!open);
      }} />
    <div ref={content} id={contentId} inert={!open} className={cn(
      "grid min-w-0 transition-[grid-template-rows,opacity] duration-(--motion-fast) ease-(--ease-out) motion-reduce:transition-none",
      open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
    )}>
      <div className="min-h-0 min-w-0 overflow-hidden">
        {visited && <div className="px-1 pt-0.5 pb-2">{children}</div>}
      </div>
    </div>
  </div>;
}
