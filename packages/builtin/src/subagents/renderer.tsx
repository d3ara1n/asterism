import { Boxes, List, Search, Hourglass, GitFork, Square, MessageSquarePlus } from "lucide-react";
import { cardRenderer, creationEntry, recordRenderer, toolRenderer, type RendererModule } from "@asterism-app/sdk/renderer";
import { subagentPoolCard as appearance } from "../shared/card-appearance";
import { subagentMessages as messages } from "../messages/subagents";
import { SubagentPool, CreateSubagentPool, PoolView, PoolList, Delegation, Delegate, Check, Wait, Steer, Cancel } from "./contract";
import { PoolCard, PoolHeader } from "./PoolCard";
import { SkillReferences } from "../skills/references";
import { delegateViews, checkViews, listViews, waitViews, steerViews, cancelViews } from "./tool-views";

export default {
  resources: [{ kind: SubagentPool.kind, label: messages.title, icon: <Boxes className="size-4" />, card: appearance }],
  cards: [cardRenderer(PoolView, { ...appearance, Body: ({ data }) => <SkillReferences><PoolCard data={data} /></SkillReferences>, Header: PoolHeader })],
  creations: [creationEntry(CreateSubagentPool, { id: CreateSubagentPool.id, label: messages.title, icon: <Boxes className="size-4" />,
    group: "resources", triggers: { menu: { initialInput: {} } } })],
  records: [recordRenderer(Delegation, {
    icon: <Boxes className="size-4" />,
    preview: "primary",
    title: () => messages.delegationRecord,
    detail: data => data.input.task,
    copyText: data => data.input.task,
  })],
  tools: [
    toolRenderer(Delegate, { ...delegateViews, icon: <GitFork className="size-3.5" /> }),
    toolRenderer(Check, { ...checkViews, icon: <Search className="size-3.5" /> }),
    toolRenderer(PoolList, { ...listViews, icon: <List className="size-3.5" /> }),
    toolRenderer(Wait, { ...waitViews, icon: <Hourglass className="size-3.5" /> }),
    toolRenderer(Steer, { ...steerViews, icon: <MessageSquarePlus className="size-3.5" /> }),
    toolRenderer(Cancel, { ...cancelViews, icon: <Square className="size-3.5" /> }),
  ],
} satisfies RendererModule;
