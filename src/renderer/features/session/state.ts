import { useEffect, useSyncExternalStore } from "react";
import type { SessionController } from "./controller";

export function useSession(controller: SessionController) {
  useEffect(() => controller.connect(), [controller]);
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  return { state, snapshot: state.data };
}
/** Resource busy state and timeline creation in progress; streaming deltas do not trigger rerenders. */
export function useSessionActivity(controller: SessionController) {
  return useSyncExternalStore(controller.subscribeProgress, controller.getActivity);
}
const noSubscription = () => () => {};

/** The controller always applies deltas. A dormant view samples the latest blocks on render
 * without scheduling renders for progress; resubscribing reads the current snapshot. */
export function useObjectLive(controller: SessionController, objectId: string, presenting: boolean) {
  return useSyncExternalStore(presenting ? controller.subscribeProgress : noSubscription, () => controller.liveOf(objectId));
}
