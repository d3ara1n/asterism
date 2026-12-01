import { useMemo } from "react";
import type { HeaderExcerptProps } from "@asterism-app/sdk/renderer";
import { headerExcerptText } from "./header-excerpt-text";
import { cn } from "./utils";

export { headerExcerptText } from "./header-excerpt-text";

/** A bounded, single-line excerpt for a shrinkable title slot. The surrounding header owns emphasis. */
export function HeaderExcerpt({ text, maxCharacters, font = "inherit" }: HeaderExcerptProps) {
  const excerpt = useMemo(() => headerExcerptText(text, maxCharacters), [text, maxCharacters]);
  return excerpt ? <span className={cn("block min-w-0 truncate", font === "mono" && "font-mono")}>{excerpt}</span> : null;
}
