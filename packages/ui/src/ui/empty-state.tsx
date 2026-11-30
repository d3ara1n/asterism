import type { ReactNode } from "react"
import { cn } from "../utils"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia } from "./empty"

/**
 * A state that stands in for absent content: empty, loading, failed, or no match. One muted icon and one short muted line,
 * with an action only when it is the way forward from here, such as a retry or a destination elsewhere.
 * The container decides placement: a settings section passes the group tone, a card or panel passes its padding.
 */
function EmptyState({ icon, label, action, className }: { icon?: ReactNode; label: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <Empty role="status" data-slot="empty-state" className={cn("gap-4", className)}>
      <EmptyHeader>
        {icon && <EmptyMedia variant="icon" className="text-muted-foreground">{icon}</EmptyMedia>}
        <EmptyDescription>{label}</EmptyDescription>
      </EmptyHeader>
      {action && <EmptyContent>{action}</EmptyContent>}
    </Empty>
  )
}

export { EmptyState }
