import type { ComponentProps } from "react";
import { useOptimisticValue } from "../optimistic-value";
import { Switch } from "./switch";

export interface OptimisticSwitchProps extends Omit<ComponentProps<typeof Switch>, "checked" | "defaultChecked" | "onCheckedChange"> {
  /** Authoritative value from the backing store or snapshot. */
  checked: boolean;
  /** Commits the chosen value asynchronously; failure rolls the switch back to the authoritative value automatically. */
  onCommit: (checked: boolean) => Promise<unknown>;
}

/** Immediate boolean setting control backed by React 19 useOptimistic without disabling while pending. */
export function OptimisticSwitch({ checked, onCommit, ...props }: OptimisticSwitchProps) {
  const [value, update] = useOptimisticValue(checked, onCommit);
  return <Switch {...props} checked={value} onCheckedChange={update} />;
}
