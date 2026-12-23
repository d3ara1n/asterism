import type { z } from "zod";
import type { BoardClaim, BoardDelete, BoardList, BoardPlan, BoardRead, BoardUpdate, NotifiedRecipient } from "./contract.ts";
import { formatBoardActorLabel, type BoardCounts, type BoardModelActor, type BoardModelTaskDetail, type BoardTaskSummary } from "./model.ts";

function actorLabel(actor: BoardModelActor | null): string {
  return actor ? formatBoardActorLabel(actor) : "unassigned";
}

function notificationLabel(entry: NotifiedRecipient): string {
  const label = formatBoardActorLabel(entry);
  return `${label} (${entry.events.join(", ")})`;
}

function countsLine(c: BoardCounts): string {
  return `total=${c.total} | todo=${c.todo} (ready=${c.ready}, waiting=${c.waiting}) | in_progress=${c.in_progress} | review=${c.review} | done=${c.done}${c.cancelled ? ` | cancelled=${c.cancelled}` : ""}${c.blocked ? ` | blocked=${c.blocked}` : ""}`;
}

function taskSummaryLine(task: BoardTaskSummary): string {
  const tags: string[] = [task.status];
  if (task.status === "todo") tags.push(task.isReady ? "ready" : "waiting");
  if (task.isBlocked && task.status !== "done" && task.status !== "cancelled") tags.push("blocked");
  if (task.revision > 0) tags.push(`R${task.revision}`);
  const parts: string[] = [`- **${task.id}** [${tags.join(", ")}] ${task.title}`];
  const meta: string[] = [];
  if (task.groupId) meta.push(`group:${task.groupId}`);
  if (task.owner) meta.push(`owner:${actorLabel(task.owner)}`);
  if (task.reviewer) meta.push(`reviewer:${actorLabel(task.reviewer)}`);
  if (task.blockedBy.length) meta.push(`blockedBy:${task.blockedBy.join(",")}`);
  if (task.blocks.length) meta.push(`blocks:${task.blocks.join(",")}`);
  if (task.blocker) meta.push(`blocker:"${task.blocker.slice(0, 80)}"`);
  if (meta.length) parts.push(`  (${meta.join(" | ")})`);
  return parts.join("\n");
}

function taskDetailBlock(task: BoardModelTaskDetail): string {
  const lines: string[] = [
    `### ${task.id}: ${task.title}`,
    `- Status: ${task.status}${task.isReady ? " (ready)" : task.isBlocked ? " (blocked)" : ""}${task.revision > 0 ? ` · revision R${task.revision}` : ""}`,
    `- Group: ${task.groupId ?? "none"} | Owner: ${actorLabel(task.owner)} | Reviewer: ${actorLabel(task.reviewer)}`,
  ];
  if (task.blockedBy.length) lines.push(`- Blocked by: ${task.blockedBy.join(", ")}`);
  if (task.blocks.length) lines.push(`- Blocks: ${task.blocks.join(", ")}`);
  if (task.blocker) lines.push(`- External blocker: ${task.blocker}`);
  if (task.description.trim()) lines.push("", "#### Description", task.description.trim());
  if (task.acceptance) lines.push("", "#### Acceptance", task.acceptance);
  if (task.outcome) lines.push("", "#### Outcome", task.outcome);
  if (task.reviewNote) lines.push("", "#### Review Note", task.reviewNote);
  return lines.join("\n");
}

export function listToModel(data: z.infer<typeof BoardList.schema>): string {
  const lines: string[] = [];
  if (data.goal) lines.push(`Goal: ${data.goal}`);
  lines.push(`Counts: ${countsLine(data.counts)}`);
  if (data.groups.length) {
    lines.push("", "Groups:");
    for (const group of data.groups) {
      lines.push(`- **${group.id}** ${group.title} (${group.counts.done}/${group.counts.total} done, ${group.counts.ready} ready, ${group.counts.in_progress} active, ${group.counts.review} review)`);
    }
  }
  lines.push("", `Tasks (${data.tasks.length}/${data.totalTasks}):`);
  if (!data.tasks.length) {
    lines.push("(none matching filter)");
  } else {
    for (const task of data.tasks) lines.push(taskSummaryLine(task));
  }
  return lines.join("\n");
}

export function readToModel(data: z.infer<typeof BoardRead.schema>): string {
  const blocks = data.tasks.map(taskDetailBlock);
  if (data.missingIds.length) {
    blocks.push(`Missing task IDs: ${data.missingIds.join(", ")}`);
  }
  return blocks.join("\n\n");
}

export function planToModel(data: z.infer<typeof BoardPlan.schema>): string {
  const lines: string[] = [`Board plan applied (${countsLine(data.counts)}).`];
  if (data.createdGroups.length) {
    lines.push("Created groups: " + data.createdGroups.map(g => g.key ? `${g.id} (key:${g.key}) ${g.title}` : `${g.id} ${g.title}`).join("; "));
  }
  if (data.updatedGroups.length) lines.push(`Updated groups: ${data.updatedGroups.join(", ")}`);
  if (data.removedGroups.length) lines.push(`Removed groups: ${data.removedGroups.join(", ")}`);
  if (data.createdTasks.length) {
    lines.push("Created tasks:");
    for (const task of data.createdTasks) {
      lines.push(`- ${task.id}${task.key ? ` (key:${task.key})` : ""}: ${task.title}${task.isReady ? " [ready]" : ""}`);
    }
  }
  if (data.notified.length) {
    lines.push("Notified: " + data.notified.map(notificationLabel).join("; "));
  }
  return lines.join("\n");
}

export function updateToModel(data: z.infer<typeof BoardUpdate.schema>): string {
  const lines: string[] = [
    data.changed
      ? `Updated ${data.task.id}: ${data.task.title} [${data.task.status}${data.task.revision > 0 ? `, R${data.task.revision}` : ""}]`
      : `No changes on ${data.task.id}.`,
  ];
  if (data.unblockedTaskIds.length) lines.push(`Unblocked: ${data.unblockedTaskIds.join(", ")}`);
  if (data.notified.length) {
    lines.push("Notified: " + data.notified.map(notificationLabel).join("; "));
  }
  return lines.join("\n");
}

export function claimToModel(data: z.infer<typeof BoardClaim.schema>): string {
  return data.changed
    ? `Claimed ${data.task.id} (${data.task.title}) and moved it to in_progress.\n\n${taskDetailBlock(data.task)}`
    : `Already claimed ${data.task.id} (${data.task.title}).`;
}

export function deleteToModel(data: z.infer<typeof BoardDelete.schema>): string {
  const lines = [`Deleted ${data.kind} ${data.deletedId}.`];
  if (data.affectedTaskIds.length) {
    lines.push(`Affected tasks: ${data.affectedTaskIds.join(", ")}`);
  }
  if (data.notified.length) {
    lines.push("Notified: " + data.notified.map(notificationLabel).join("; "));
  }
  return lines.join("\n");
}
