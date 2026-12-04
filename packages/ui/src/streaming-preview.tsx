import type { ReactNode } from "react";

/** Shared tail window for streaming bodies: fixed height with a top fade, and content moves upward naturally with layout. Set `active={false}` to unwrap styling without remounting children. */
export function StreamingPreview({ active = true, children }: { active?: boolean; children: ReactNode }) {
  return <div className={active ? "flex h-32 flex-col justify-end overflow-hidden [mask-image:linear-gradient(to_bottom,transparent,black_1.5rem)]" : undefined}
    inert={active || undefined} aria-hidden={active || undefined}>
    <div className={active ? "min-w-0 shrink-0" : undefined}>{children}</div>
  </div>;
}
