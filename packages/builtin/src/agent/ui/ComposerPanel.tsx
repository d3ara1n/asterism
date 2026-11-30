import { useState } from "react";
import { useRendererObject } from "@asterism-app/sdk/renderer";
import { builtin } from "@asterism-app/builtin-api/contracts";
import type { AgentComposerPanelProps } from "@asterism-app/builtin-api/renderer";
import { ScrollArea } from "@asterism-app/ui/ui/scroll-area";
import { ComposerSection } from "./ComposerSection";

const disclosureKey = builtin.name("agent.composer-panels");

/** A plugin section in the composer tray. The Agent object retains which panels the reader opened. */
export function ComposerPanel({ contributionId, id, title, icon, count, summary, actions, children }: AgentComposerPanelProps & {
  contributionId: string;
}) {
  const { retained } = useRendererObject();
  const expanded = retained.get(disclosureKey, () => new Set<string>());
  const identity = JSON.stringify([contributionId, id]);
  const [open, setOpen] = useState(() => expanded.has(identity));
  return <ComposerSection title={title} icon={icon} count={count} summary={summary} actions={actions} open={open}
    onOpenChange={next => {
      if (next) expanded.add(identity); else expanded.delete(identity);
      setOpen(next);
    }}>
    {/* The body inherits caption-sized text so plugin rows match the drafts beneath them. */}
    <ScrollArea type="auto" className="max-h-[min(12rem,35cqh)] text-xs leading-relaxed" contentClassName="p-0.5" viewportClassName="h-auto">
      {children}
    </ScrollArea>
  </ComposerSection>;
}
