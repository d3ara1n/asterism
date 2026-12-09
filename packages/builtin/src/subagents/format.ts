import type { TaskSnapshot } from "./contract.ts";

/** Format a Subagent Pool delegation snapshot and its non-empty sections as Markdown. */
export function formatSubagentTaskMarkdown(task: TaskSnapshot): string {
  const heading = task.input.name ? `${task.input.id} · ${task.input.name}` : task.input.id;
  const status = task.status.phase === "finished" ? task.status.outcome : task.status.phase;
  const lines: string[] = [
    `# ${heading}`,
    "",
    `- ID: ${task.input.id}`,
    `- Status: ${status}`,
    `- Role: ${task.input.role}`,
  ];
  if (task.output.usage.model) lines.push(`- Model: ${task.output.usage.model}`);
  lines.push(`- Submitted by: ${task.input.submittedBy.title}`);
  lines.push("", "## Task", "", task.input.task);
  if (task.input.context && task.input.context.trim()) {
    lines.push("", "## Background", "", task.input.context);
  }
  if (task.output.result && task.output.result.trim()) {
    lines.push("", "## Report", "", task.output.result);
  }
  if (task.status.phase === "finished" && task.status.message && task.status.message.trim()) {
    lines.push("", "## Outcome note", "", task.status.message);
  }
  return lines.join("\n");
}
