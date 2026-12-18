import { Boxes, List, ClipboardList, Hourglass, GitFork, Square, MessageSquarePlus } from "lucide-react";
import { withValues } from "@asterism-app/sdk/contracts";
import { cardRenderer, creationEntry, recordRenderer, toolRenderer, type RendererModule } from "@asterism-app/sdk/renderer";
import { subagentPoolCard as appearance } from "../shared/card-appearance";
import { subagentMessages as messages } from "../messages/subagents";
import {
  SubagentPool, CreateSubagentPool, PoolView, PoolList, Delegation, Delegate, Check, Wait, Steer, Cancel,
  ListSubagentReferenceItems, ReadSubagentTask, parseSubagentTaskLocation, subagentTaskLocation,
} from "./contract";
import { PoolCard, PoolHeader, SubagentTaskIsland } from "./PoolCard";
import { stateOf } from "./task-parts";
import { SkillReferences } from "../skills/references";
import { delegateViews, checkViews, listViews, waitViews, steerViews, cancelViews } from "./tool-views";

export default {
  resources: [{
    kind: SubagentPool.kind,
    label: messages.title,
    icon: <Boxes size={16} />,
    card: appearance,
    referenceTargets: {
      kind: "list",
      async list({ calls, resource, signal }) {
        const tasks = await calls.invoke(ListSubagentReferenceItems, {}, { object: resource, signal });
        return tasks.toReversed().map(task => ({
          label: task.name ? `${task.id} · ${task.name}` : `${task.id} · ${task.task}`,
          location: subagentTaskLocation(task.id),
          keywords: [task.id, task.role],
          detail: withValues(messages.state, { state: stateOf(task.status) }),
        }));
      },
    },
    async open(location, { resource, calls, island, origin, focus, openChannel }) {
      const taskId = parseSubagentTaskLocation(location);
      if (!taskId) return false;
      const task = await calls.invoke(ReadSubagentTask, { id: taskId }, { object: resource })
        .then(frame => frame.task, () => null);
      const label = task?.input.name ? `${taskId} · ${task.input.name}` : taskId;
      return island.open({
        key: `subagent-task:${resource.sessionId}:${resource.id}:${taskId}`,
        label,
        icon: <Boxes size={16} />,
        size: "content",
        origin,
        render: () => <SubagentTaskIsland resource={resource} id={taskId} openChannel={openChannel} />,
      }, { focus });
    },
  }],
  cards: [cardRenderer(PoolView, { ...appearance, Body: ({ data }) => <SkillReferences><PoolCard data={data} /></SkillReferences>, Header: PoolHeader })],
  creations: [creationEntry(CreateSubagentPool, { id: CreateSubagentPool.id, label: messages.title, icon: <Boxes size={16} />,
    group: "resources", triggers: { menu: { initialInput: {} } } })],
  records: [recordRenderer(Delegation, {
    icon: <Boxes size={16} />,
    title: () => messages.delegationRecord,
    detail: data => data.input.task,
    copyText: data => data.input.task,
  })],
  tools: [
    toolRenderer(Delegate, { ...delegateViews, icon: <GitFork size={14} /> }),
    toolRenderer(Check, { ...checkViews, icon: <ClipboardList size={14} /> }),
    toolRenderer(PoolList, { ...listViews, icon: <List size={14} /> }),
    toolRenderer(Wait, { ...waitViews, icon: <Hourglass size={14} /> }),
    toolRenderer(Steer, { ...steerViews, icon: <MessageSquarePlus size={14} /> }),
    toolRenderer(Cancel, { ...cancelViews, icon: <Square size={14} /> }),
  ],
} satisfies RendererModule;
