import { parseAgentUrl, parseModelUrl, parseResourceUrl, parseSessionUrl, parseSkillUrl } from "@asterism-app/sdk/contracts";

import type { ReferenceKind } from "@asterism-app/sdk/ui";

/** The scheme a reference destination uses; null for other destinations. */
export function referenceKind(href: string): ReferenceKind | null {
  if (parseSkillUrl(href)) return "skill";
  if (parseModelUrl(href)) return "model";
  if (parseAgentUrl(href)) return "agent";
  if (parseSessionUrl(href)) return "session";
  return parseResourceUrl(href) ? "resource" : null;
}

/** Split at the first colon, keeping the separator and all following text in the supplement. */
export function splitReferenceLabel(label: string): { primary: string; supplement: string | null } {
  const separator = label.indexOf(":");
  return separator < 0 ? { primary: label, supplement: null }
    : { primary: label.slice(0, separator), supplement: label.slice(separator) };
}
