import type { Transition } from "motion/react";

/** Matches the public --ease-out curve. */
export const conversationEase = [0.2, 0.8, 0.2, 1] as const;
/** Short conversation animations, consistent with public --motion-fast / --ease-out. */
export const conversationTransition = { duration: 0.2, ease: conversationEase } satisfies Transition;
export const immediateTransition: Transition = { duration: 0 };

export interface TimelineMotionPreset {
  initial: { opacity: number; y?: number; scale?: number };
  animate: { opacity: number; y?: number; scale?: number };
  origin?: string;
}

/** New messages, process summaries and maintenance markers animate only on entry. */
export const timelinePresenceMotion = {
  default: {
    initial: { opacity: 0, y: 6 },
    animate: { opacity: 1, y: 0 },
  },
  userMessage: {
    initial: { opacity: 0, y: 8 },
    animate: { opacity: 1, y: 0 },
  },
  incomingMessage: {
    initial: { opacity: 0, scale: 0.985 },
    animate: { opacity: 1, scale: 1 },
    origin: "left top",
  },
} as const satisfies Record<string, TimelineMotionPreset>;

export type TimelinePresenceVariant = keyof typeof timelinePresenceMotion;
