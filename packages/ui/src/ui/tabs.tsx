import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "../utils"
import { Tabs as TabsPrimitive } from "radix-ui"
import { raisedIndicatorSurface, recessedTrackSurface, useTravellingIndicator } from "../travelling-indicator"

function Tabs({
  className,
  orientation = "horizontal",
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Root>) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      data-orientation={orientation}
      orientation={orientation}
      className={cn(
        "group/tabs flex gap-2 data-[orientation=horizontal]:flex-col",
        className
      )}
      {...props}
    />
  )
}

const tabsListVariants = cva(
  "group/tabs-list relative isolate inline-flex w-fit items-center justify-center rounded-lg p-[3px] text-muted-foreground group-data-[orientation=horizontal]/tabs:h-9 group-data-[orientation=vertical]/tabs:h-fit group-data-[orientation=vertical]/tabs:flex-col data-[variant=line]:rounded-none",
  {
    variants: {
      variant: {
        default: recessedTrackSurface,
        line: "gap-1 bg-transparent",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

// aria-selected rather than data-state: a trigger composed with a tooltip trigger reports the tooltip state in data-state.
const activeTab = (root: HTMLElement) => root.querySelector<HTMLElement>("[role=tab][aria-selected=true]")

// Local change: one indicator travels to the active trigger, a raised fill for the default variant and an underline for line.
function TabsList({
  className,
  variant = "default",
  children,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List> &
  VariantProps<typeof tabsListVariants>) {
  const root = React.useRef<HTMLDivElement>(null)
  useTravellingIndicator(root, true, activeTab)
  return (
    <TabsPrimitive.List
      ref={root}
      data-slot="tabs-list"
      data-variant={variant}
      className={cn(tabsListVariants({ variant }), className)}
      {...props}
    >
      <span
        aria-hidden="true"
        data-slot="tabs-indicator"
        className={cn(
          "pointer-events-none absolute top-0 left-0 -z-10 opacity-[var(--indicator-opacity,0)] group-data-[indicator-ready=true]/tabs-list:transition-[translate,width,height,opacity] group-data-[indicator-ready=true]/tabs-list:duration-250 group-data-[indicator-ready=true]/tabs-list:ease-(--ease-out)",
          variant === "line"
            ? "bg-foreground group-data-[orientation=horizontal]/tabs:h-0.5 group-data-[orientation=horizontal]/tabs:w-[var(--indicator-width,0px)] group-data-[orientation=horizontal]/tabs:[translate:var(--indicator-x,0px)_calc(var(--indicator-y,0px)+var(--indicator-height,0px)+3px)] group-data-[orientation=vertical]/tabs:h-[var(--indicator-height,0px)] group-data-[orientation=vertical]/tabs:w-0.5 group-data-[orientation=vertical]/tabs:[translate:calc(var(--indicator-x,0px)+var(--indicator-width,0px)+2px)_var(--indicator-y,0px)]"
            : cn("h-[var(--indicator-height,0px)] w-[var(--indicator-width,0px)] rounded-md [translate:var(--indicator-x,0px)_var(--indicator-y,0px)]", raisedIndicatorSurface)
        )}
      />
      {children}
    </TabsPrimitive.List>
  )
}

function TabsTrigger({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        "relative inline-flex h-[calc(100%-1px)] flex-1 items-center justify-center gap-1.5 rounded-md border border-transparent px-2 py-1 text-sm font-medium whitespace-nowrap text-foreground/60 transition-colors duration-(--motion-fast) ease-(--ease-out) group-data-[orientation=vertical]/tabs:w-full group-data-[orientation=vertical]/tabs:justify-start hover:text-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-1 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 dark:text-muted-foreground dark:hover:text-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        "aria-selected:text-foreground dark:aria-selected:text-foreground",
        className
      )}
      {...props}
    />
  )
}

// Local change: Radix suppresses the initial activation and owns unmounting. A force-mounted panel owns its own motion.
function TabsContent({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn("flex-1 outline-none", !props.forceMount && "tab-content-motion", className)}
      {...props}
    />
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent, tabsListVariants }
