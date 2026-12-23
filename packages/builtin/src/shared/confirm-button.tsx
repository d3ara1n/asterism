import type { ReactNode } from "react";
import { IconButton, Popover, PopoverContent, PopoverTrigger } from "@asterism-app/sdk/ui";
import styles from "./shared.module.css";

/** A destructive action whose confirmation is anchored to the button itself; children hold the consequence and the confirm actions. */
export function ConfirmButton({ label, icon, open, onOpenChange, disabled = false, size, children }: {
  label: string; icon: ReactNode; open: boolean; onOpenChange(open: boolean): void; disabled?: boolean; size?: "icon-xs" | "icon-sm"; children: ReactNode;
}) {
  return <Popover open={open} onOpenChange={onOpenChange}>
    <IconButton label={label} disabled={disabled} size={size} className={styles.destructiveTrigger} asChild>
      <PopoverTrigger>{icon}</PopoverTrigger>
    </IconButton>
    <PopoverContent align="end" className={styles.confirmPopover}>{children}</PopoverContent>
  </Popover>;
}
