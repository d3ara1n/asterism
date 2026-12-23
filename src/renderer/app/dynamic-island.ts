import { createContext, useContext, useSyncExternalStore } from "react";
import type { ApplicationController } from "./controller";

export const DynamicIslandController = createContext<ApplicationController | null>(null);

/** Only changes to the desktop projection invalidate pin menus and settings. */
export function useDynamicIslandState() {
  const controller = useContext(DynamicIslandController)!;
  return useSyncExternalStore(controller.subscribe, () => controller.getSnapshot().island);
}
