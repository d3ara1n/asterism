import { referenceMarkdown, resourceUrl } from "@asterism-app/sdk/contracts";
import { definePrefixedLocation, sliceSnippet } from "../shared/reference-location.ts";

const turns = definePrefixedLocation("turns");
export const agentTurnLocation = turns.format;
/** Parse an Agent reference location (`turns/<recordId>` or a bare single-segment `<recordId>`) into its turn input record ID. */
export const parseAgentTurnLocation = turns.parse;

/** Format a Markdown reference link pointing to an Agent turn. */
export function formatAgentTurnReference(agentId: string, recordId: string, title: string, preview?: string): string {
  const snippet = preview ? sliceSnippet(preview) : "";
  const label = snippet ? `${title}: ${snippet}` : title;
  return referenceMarkdown(label, resourceUrl(agentId, agentTurnLocation(recordId)));
}
