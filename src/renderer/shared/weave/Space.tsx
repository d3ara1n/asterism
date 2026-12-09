import type { CSSProperties, ReactNode } from "react";
import { cn } from "@asterism-app/ui/utils";

/** Page declaration: one stop in Space. */
export interface PageSpec { id: string; label: string; content: ReactNode }

/**
 * Managed space: the only layer within the window content area responsible for its relationship to the window (padding is determined by --space-inset).
 * Pages are tiled left to right (shallower on the left, deeper on the right) and switch by whole-page translation; offscreen pages remain mounted but inert.
 * Pages and islands are positioned only relative to Space and are unaware of the titlebar.
 */
export function Space({ pages, active, className }: { pages: PageSpec[]; active: string; className?: string }) {
  const index = Math.max(0, pages.findIndex(page => page.id === active));
  return <div className={cn("space", className)}>
    {/* CSS calculates page width and gaps; translation uses transform transitions without relying on measurement. */}
    <div className="space-track" style={{ "--page-index": index } as CSSProperties}>
      {pages.map(page => <section key={page.id} id={`page-${page.id}`} tabIndex={-1} aria-label={page.label}
        inert={page.id !== active} aria-hidden={page.id !== active || undefined}
        className="space-page">
        {page.content}
      </section>)}
    </div>
  </div>;
}
