import type { Transition } from "motion/react";

/** Matches the public --ease-out curve. */
export const conversationEase = [0.2, 0.8, 0.2, 1] as const;
/** Short conversation animations, consistent with public --motion-fast / --ease-out. */
export const conversationTransition: Transition = { duration: 0.2, ease: conversationEase };
export const immediateTransition: Transition = { duration: 0 };

export interface TimelineMotionPreset {
  initial: { opacity: number; y?: number; scale?: number };
  animate: { opacity: number; y?: number; scale?: number };
  exit: { opacity: number; y?: number; scale?: number };
  origin?: string;
}

/** Shared timeline presence motion: user input rises from the composer, incoming messages settle in place, and process transitions keep vertical continuity. */
export const timelinePresenceMotion = {
  default: {
    initial: { opacity: 0, y: 6 },
    animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, y: 6 },
  },
  userMessage: {
    initial: { opacity: 0, y: 8 },
    animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, y: 8 },
  },
  incomingMessage: {
    initial: { opacity: 0, scale: 0.985 },
    animate: { opacity: 1, scale: 1 },
    exit: { opacity: 0, scale: 0.985 },
    origin: "left top",
  },
} as const satisfies Record<string, TimelineMotionPreset>;

export type TimelinePresenceVariant = keyof typeof timelinePresenceMotion;
