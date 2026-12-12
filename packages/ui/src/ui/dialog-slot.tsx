import { createContext, useContext, useLayoutEffect, useState, type ReactElement, type ReactNode } from "react";

type Child = ReactElement | null | undefined | false;
const Slot = createContext<{ child: Child; retain(child: Child): void } | null>(null);

/** Retain a conditional dialog's business component only while its Radix content is mounted. */
export function DialogSlot({ children }: { children: Child }) {
  const [retained, retain] = useState<Child>(null);
  if (!children && !retained) return null;
  return <Slot value={{ child: children, retain }}>{children || retained}</Slot>;
}

export function useDialogClosing() {
  const slot = useContext(Slot);
  return !!slot && !slot.child;
}

/** Radix unmounts the content after exit or immediately with reduced motion. Nested dialogs own their lifetime. */
export function DialogBody({ children }: { children: ReactNode }) {
  const slot = useContext(Slot);
  const retain = slot?.retain;
  const child = slot?.child;
  useLayoutEffect(() => {
    if (child) retain?.(child);
  }, [child, retain]);
  useLayoutEffect(() => () => retain?.(null), [retain]);
  return <Slot value={null}>{children}</Slot>;
}
