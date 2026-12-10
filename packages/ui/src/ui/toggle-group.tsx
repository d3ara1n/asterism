"use client"

import * as React from "react"
import { type VariantProps } from "class-variance-authority"
import { cn } from "../utils"
import { ToggleGroup as ToggleGroupPrimitive } from "radix-ui"

import { toggleVariants } from "./toggle"
import { raisedIndicatorSurface, recessedTrackSurface, useTravellingIndicator } from "../travelling-indicator"

// Local change: the segmented variant draws a track with one indicator that travels to the selected item.
type ToggleGroupVariant = VariantProps<typeof toggleVariants>["variant"] | "segmented"

const ToggleGroupContext = React.createContext<
  Omit<VariantProps<typeof toggleVariants>, "variant"> & {
    variant?: ToggleGroupVariant
    spacing?: number
  }
>({
  size: "default",
  variant: "default",
  spacing: 0,
})

const selectedSegment = (root: HTMLElement) => root.querySelector<HTMLElement>("[data-slot=toggle-group-item][data-state=on]")

function ToggleGroup({
  className,
  variant,
  size,
  spacing = 0,
  children,
  ...props
}: React.ComponentProps<typeof ToggleGroupPrimitive.Root> &
  Omit<VariantProps<typeof toggleVariants>, "variant"> & {
    variant?: ToggleGroupVariant
    spacing?: number
  }) {
  const segmented = variant === "segmented"
  const gap = segmented ? 0.5 : spacing
  const root = React.useRef<HTMLDivElement>(null)
  useTravellingIndicator(root, segmented, selectedSegment)
  return (
    <ToggleGroupPrimitive.Root
      ref={root}
      data-slot="toggle-group"
      data-variant={variant}
      data-size={size}
      data-spacing={gap}
      style={{ "--gap": gap } as React.CSSProperties}
      className={cn(
        "group/toggle-group flex w-fit items-center gap-[--spacing(var(--gap))] rounded-md data-[spacing=default]:data-[variant=outline]:shadow-xs",
        segmented && cn("relative isolate p-0.5", recessedTrackSurface),
        className
      )}
      {...props}
    >
      {segmented && <span aria-hidden="true" data-slot="toggle-group-indicator"
        className={cn(
          "pointer-events-none absolute inset-y-0.5 left-0 -z-10 rounded-sm group-data-[indicator-ready=true]/toggle-group:transition-[translate,width,opacity] group-data-[indicator-ready=true]/toggle-group:duration-250 group-data-[indicator-ready=true]/toggle-group:ease-(--ease-out)",
          raisedIndicatorSurface,
        )}
        style={{ translate: "var(--indicator-x, 0) 0", width: "var(--indicator-width, 0)", opacity: "var(--indicator-opacity, 0)" }} />}
      <ToggleGroupContext.Provider value={{ variant, size, spacing: gap }}>
        {children}
      </ToggleGroupContext.Provider>
    </ToggleGroupPrimitive.Root>
  )
}

function ToggleGroupItem({
  className,
  children,
  variant,
  size,
  ...props
}: React.ComponentProps<typeof ToggleGroupPrimitive.Item> &
  VariantProps<typeof toggleVariants>) {
  const context = React.useContext(ToggleGroupContext)
  const segmented = context.variant === "segmented"
  const resolvedSize = context.size || size

  return (
    <ToggleGroupPrimitive.Item
      data-slot="toggle-group-item"
      data-variant={context.variant || variant}
      data-size={resolvedSize}
      data-spacing={context.spacing}
      className={cn(
        toggleVariants({
          variant: context.variant === "segmented" ? "default" : context.variant || variant,
          size: resolvedSize,
        }),
        "w-auto min-w-0 shrink-0 px-3 focus:z-10 focus-visible:z-10",
        "data-[spacing=0]:rounded-none data-[spacing=0]:shadow-none data-[spacing=0]:first:rounded-l-md data-[spacing=0]:last:rounded-r-md data-[spacing=0]:data-[variant=outline]:border-l-0 data-[spacing=0]:data-[variant=outline]:first:border-l",
        segmented && "rounded-sm px-2.5 text-muted-foreground transition-colors hover:bg-transparent hover:text-foreground data-[state=on]:bg-transparent data-[state=on]:text-foreground",
        segmented && (resolvedSize === "sm" ? "h-7 min-w-7" : resolvedSize === "lg" ? "h-9 min-w-9" : "h-8 min-w-8"),
        className
      )}
      {...props}
    >
      {children}
    </ToggleGroupPrimitive.Item>
  )
}

export { ToggleGroup, ToggleGroupItem }
