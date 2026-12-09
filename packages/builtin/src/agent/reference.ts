import { referenceMarkdown, resourceUrl } from "@asterism-app/sdk/contracts";

export const agentTurnLocation = (recordId: string) => `turns/${recordId}`;

/** Parse an Agent reference location (`turns/<recordId>` or a bare single-segment `<recordId>`) into its turn input record ID. */
export function parseAgentTurnLocation(location: string): string | null {
  const trimmed = location.trim();
  if (!trimmed) return null;
  const id = trimmed.startsWith("turns/") ? trimmed.slice("turns/".length) : trimmed;
  return id.length > 0 && !id.includes("/") ? id : null;
}

/** Format a Markdown reference link pointing to an Agent turn. */
export function formatAgentTurnReference(agentId: string, recordId: string, title: string, preview?: string): string {
  const snippet = preview?.replace(/\s+/gu, " ").trim() ?? "";
  const label = snippet ? `${title}: ${snippet.length > 36 ? `${snippet.slice(0, 36)}…` : snippet}` : title;
  return referenceMarkdown(label, resourceUrl(agentId, agentTurnLocation(recordId)));
}
