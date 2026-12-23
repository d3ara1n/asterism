import { parseResourceCallText, parseTimedSource, type Json, type ToolCallInput, type ToolInputDraft } from "@asterism-app/sdk/contracts";
import { parseWriteInput } from "./write-input.ts";

const previewLength = 120;
export function oneLine(text: string): string {
  const flat = text.replace(/\s+/gu, " ").trim();
  return flat.length > previewLength ? `${flat.slice(0, previewLength)}…` : flat;
}
/** First readable string in tool arguments, without assuming any tool's schema. */
function preview(value: Json | undefined, depth = 0): string | null {
  if (typeof value === "string") return value.trim() ? oneLine(value) : null;
  if (Array.isArray(value)) {
    const strings = value.filter((item): item is string => typeof item === "string");
    return strings.length ? oneLine(strings.join(", ")) : null;
  }
  if (value === null || typeof value !== "object" || depth > 1) return null;
  for (const child of Object.values(value)) {
    const found = preview(child, depth + 1);
    if (found) return found;
  }
  return null;
}
/** Summarize the selected operation and its input independently of the dispatch envelope. */
export function summarizeToolCall(name: string, input: ToolCallInput | null, draft: ToolInputDraft | null): { name: string; subject: string | null } {
  const args = input?.kind === "structured" ? input.value : null;
  if (name === "resource_call" && args && typeof args === "object" && !Array.isArray(args) && typeof args.tool === "string")
    return { name: args.tool, subject: preview(args.target ?? null) ?? preview(args.args) };
  const text = input?.kind === "freeform" ? input.text : draft?.kind === "freeform" ? draft.text : null;
  if (text === null) return { name, subject: preview(args) };
  const selection = name === "resource_call_text" ? parseResourceCallText(text) : null;
  if (selection?.tool === "write") {
    const write = parseWriteInput(selection.body);
    return { name: selection.tool, subject: preview(write?.path ?? write?.id ?? write?.content ?? selection.body) };
  }
  if (name === "resource_script" || selection?.tool === "exec") {
    const source = parseTimedSource(selection?.body ?? text);
    return { name: selection?.tool ?? name, subject: preview("body" in source ? source.body : selection?.body ?? text) };
  }
  return { name: selection?.tool ?? name, subject: preview(selection?.body ?? text) };
}
