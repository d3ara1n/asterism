import type { Json, ModelInputPart } from "@asterism-app/sdk/contracts";
import type { McpCallData } from "./contract.ts";

function jsonEqual(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (typeof left !== "object" || typeof right !== "object" || left === null || right === null) return false;
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right) && left.length === right.length
      && left.every((item, index) => jsonEqual(item, right[index]));
  }
  const leftObj = left as Record<string, unknown>, rightObj = right as Record<string, unknown>;
  const leftKeys = Object.keys(leftObj), rightKeys = Object.keys(rightObj);
  return leftKeys.length === rightKeys.length
    && leftKeys.every(key => Object.hasOwn(rightObj, key) && jsonEqual(leftObj[key], rightObj[key]));
}

function containsStructured(parts: ModelInputPart[], value: Json): boolean {
  return parts.some(part => {
    if (part.kind !== "text") return false;
    try { return jsonEqual(JSON.parse(part.text), value); } catch { return false; }
  });
}
/** Keeps only one copy of structured output and its JSON text duplicate; shared by model projection and result views. */
export function extraStructured(data: McpCallData): { value: Json } | null {
  return data.structuredContent !== undefined && !containsStructured(data.parts, data.structuredContent) ? { value: data.structuredContent } : null;
}
/** Remote text is often serialized JSON; parseable objects and arrays are displayed with indentation, while other text is preserved. */
export function displayText(text: string): string {
  const trimmed = text.trim();
  if (!/^[[{]/u.test(trimmed)) return text;
  try { return JSON.stringify(JSON.parse(trimmed), null, 2); } catch { return text; }
}
