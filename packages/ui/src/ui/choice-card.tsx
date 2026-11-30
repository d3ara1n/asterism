import * as React from "react"
import { RadioGroup as RadioGroupPrimitive } from "radix-ui"
import { cn } from "../utils"
import { useTravellingIndicator } from "../travelling-indicator"

/** The bordered, checked look shared by tiles and cards: a primary edge over a faint primary tint. */
const checkedSurface = "border-primary bg-primary/5 dark:bg-primary/10"

const checkedTile = (root: HTMLElement) => root.querySelector<HTMLElement>(":scope > [role=radio][data-state=checked]")

/**
 * Single choice among a few short options without descriptions: equal-width bordered tiles that fill the field.
 * The checked edge and tint travel to the chosen tile. Children are ChoiceTile elements.
 */
function ChoiceTiles({
  className,
  children,
  ...props
}: Omit<React.ComponentProps<typeof RadioGroupPrimitive.Root>, "ref" | "orientation">) {
  const root = React.useRef<HTMLDivElement>(null)
  useTravellingIndicator(root, true, checkedTile)
  return (
    <RadioGroupPrimitive.Root
      ref={root}
      data-slot="choice-tiles"
      orientation="horizontal"
      className={cn("group/choice-tiles relative grid w-full auto-cols-fr grid-flow-col gap-2", className)}
      {...props}
    >
      {children}
      <span
        aria-hidden="true"
        data-slot="choice-tiles-indicator"
        className={cn(
          "pointer-events-none absolute top-0 left-0 rounded-md border opacity-[var(--indicator-opacity,0)]",
          "h-[var(--indicator-height,0px)] w-[var(--indicator-width,0px)] [translate:var(--indicator-x,0px)_var(--indicator-y,0px)]",
          "group-data-[indicator-ready=true]/choice-tiles:transition-[translate,width,height,opacity] group-data-[indicator-ready=true]/choice-tiles:duration-250 group-data-[indicator-ready=true]/choice-tiles:ease-(--ease-out)",
          checkedSurface
        )}
      />
    </RadioGroupPrimitive.Root>
  )
}

function ChoiceTile({ className, ...props }: React.ComponentProps<typeof RadioGroupPrimitive.Item>) {
  return (
    <RadioGroupPrimitive.Item
      data-slot="choice-tile"
      className={cn(
        "flex min-h-9 min-w-0 items-center justify-center rounded-md border border-input bg-transparent px-3 py-2 text-center text-sm leading-snug font-medium text-balance text-muted-foreground shadow-xs outline-none",
        "transition-[color,border-color,background-color,box-shadow] duration-(--motion-fast) ease-(--ease-out)",
        "hover:bg-accent/60 hover:text-foreground data-[state=checked]:text-foreground data-[state=checked]:hover:bg-transparent",
        "focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30",
        className
      )}
      {...props}
    />
  )
}

/** Single choice among described options: separate bordered cards, each holding a radio and its explanation. */
function RadioCardGroup({ className, ...props }: React.ComponentProps<typeof RadioGroupPrimitive.Root>) {
  return <RadioGroupPrimitive.Root data-slot="radio-group" data-variant="cards" className={cn("grid w-full gap-2", className)} {...props} />
}

/** Independent described choices with the card presentation. */
function CheckboxCardGroup({ className, ...props }: React.ComponentProps<"div">) {
  return <div role="group" data-slot="checkbox-group" data-variant="cards" className={cn("grid w-full gap-2", className)} {...props} />
}

/**
 * One card: the control, then its content. The whole card is the control's label, so htmlFor names the control's id.
 * A card whose content holds its own form control, such as a free-text answer, renders as a div; its control needs an accessible name.
 * Buttons inside a card, such as a detail trigger, keep their own clicks.
 */
function ChoiceCard({
  control,
  element = "label",
  className,
  children,
  htmlFor,
  ...props
}: Omit<React.HTMLAttributes<HTMLElement>, "children"> & { control: React.ReactNode; children?: React.ReactNode; htmlFor?: string; element?: "label" | "div" }) {
  const shared = {
    "data-slot": "choice-card",
    className: cn(
      "flex items-start gap-3 rounded-md border border-input px-3 py-2.5 text-sm shadow-xs transition-[border-color,background-color,box-shadow] duration-(--motion-fast) ease-(--ease-out) dark:bg-input/30",
      "[&>[role=checkbox]]:mt-0.5 [&>[role=radio]]:mt-0.5",
      "hover:border-ring/70 has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-primary/5 dark:has-[[data-state=checked]]:bg-primary/10",
      "has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50",
      "has-disabled:cursor-not-allowed has-disabled:opacity-50",
      element === "label" && "cursor-pointer",
      className
    ),
    ...props,
  }
  const content = <>
    {control}
    <span data-slot="choice-card-content" className="flex min-w-0 flex-1 flex-col gap-1">{children}</span>
  </>
  return element === "label" ? <label htmlFor={htmlFor} {...shared}>{content}</label> : <div {...shared}>{content}</div>
}

function ChoiceCardTitle({ className, ...props }: React.ComponentProps<"span">) {
  return <span data-slot="choice-card-title" className={cn("flex min-w-0 flex-wrap items-center gap-2 leading-snug font-medium", className)} {...props} />
}

function ChoiceCardDescription({ className, ...props }: React.ComponentProps<"span">) {
  return <span data-slot="choice-card-description" className={cn("leading-normal text-muted-foreground text-pretty", className)} {...props} />
}

export { ChoiceTiles, ChoiceTile, RadioCardGroup, CheckboxCardGroup, ChoiceCard, ChoiceCardTitle, ChoiceCardDescription }
