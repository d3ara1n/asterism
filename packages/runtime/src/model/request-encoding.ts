import type { ThinkingLevel } from "@asterism-app/sdk/contracts";
import type { Compatibility } from "./compatibility.ts";
import { ModelFailure } from "./contract.ts";

export type Body = Record<string, unknown>;

export function requestObject(value: unknown): Body {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new ModelFailure("protocol_encoding", "The request encoder received an invalid request object.");
  return value as Body;
}

/** Explicit mappings win; off maps to "none" and other levels pass through unchanged unless the protocol renames them. */
export function mappedEffort(level: ThinkingLevel, mappings: Compatibility, rename: Partial<Record<ThinkingLevel, string>> = {}): string | null {
  const custom = mappings.levels[level];
  if (custom !== undefined) return custom;
  return level === "off" ? "none" : rename[level] ?? level;
}
