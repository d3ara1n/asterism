import { Children, Fragment, type ReactNode } from "react";
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemSeparator, ItemTitle } from "@asterism-app/ui/ui/item";
import { cn } from "@asterism-app/ui/utils";

/** Settings group section: heading above and grouped rows or content below. */
export function SettingsSection({ title, hint, action, children }: { title: string; hint?: string; action?: ReactNode; children: ReactNode }) {
  return <section className="mt-6 first:mt-2">
    <div className="mb-2 flex items-end justify-between gap-4 px-1">
      <div className="min-w-0 flex-1"><h3 className="type-section">{title}</h3>{hint && <p className="type-caption mt-0.5">{hint}</p>}</div>
      {action && <div className="flex shrink-0 items-center">{action}</div>}
    </div>
    {children}
  </section>;
}

/** Recessed group surface for settings rows with hairline dividers automatically placed between items. */
export function SettingsGroup({ children, className }: { children: ReactNode; className?: string }) {
  const items = Children.toArray(children);
  return <ItemGroup className={cn("surface-group", className)}>
    {items.map((child, index) => <Fragment key={index}>{index > 0 && <ItemSeparator />}{child}</Fragment>)}
  </ItemGroup>;
}

/** Settings row within a group surface: label and description on the left, control on the right. */
export function SettingsRow({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return <Item>
    <ItemContent><ItemTitle>{label}</ItemTitle>{hint && <ItemDescription>{hint}</ItemDescription>}</ItemContent>
    <ItemActions>{children}</ItemActions>
  </Item>;
}

export { SettingsSection as Section, SettingsRow as Row };
