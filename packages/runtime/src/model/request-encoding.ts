import type { ThinkingLevel } from "@asterism-app/sdk/contracts";
import type { Compatibility } from "./compatibility.ts";

export type Body = Record<string, unknown>;

/** Explicit mappings win; off maps to "none" and other levels pass through unchanged unless the protocol renames them. */
export function mappedEffort(level: ThinkingLevel, mappings: Compatibility, rename: Partial<Record<ThinkingLevel, string>> = {}): string | null {
  const custom = mappings.levels[level];
  if (custom !== undefined) return custom;
  return level === "off" ? "none" : rename[level] ?? level;
}
