import { z } from "zod";
import { uiTextSchema, type ResourceRef } from "@asterism-app/sdk/contracts";
import { coreChannel } from "./core.ts";

export const islandChannel = {
  read: coreChannel("dynamic-island.read"),
  changed: coreChannel("dynamic-island.changed"),
  enable: coreChannel("dynamic-island.enable"),
  pin: coreChannel("dynamic-island.pin"),
  view: coreChannel("dynamic-island.view"),
  drag: coreChannel("dynamic-island.drag"),
  offset: coreChannel("dynamic-island.offset"),
  surface: coreChannel("dynamic-island.surface"),
  open: coreChannel("dynamic-island.open"),
  consume: coreChannel("dynamic-island.consume"),
} as const;
export const islandDragSchema = z.strictObject({
  delta: z.number(), span: z.number().positive(), commit: z.boolean(),
}).nullable();
export const islandResourceSchema = z.strictObject({
  sessionId: z.string().min(1), id: z.string().min(1), kind: z.string().min(1),
});
export const islandPinSchema = z.strictObject({ resource: islandResourceSchema, title: uiTextSchema });
export const dynamicIslandStateSchema = z.strictObject({
  enabled: z.boolean(),
  pins: z.array(islandPinSchema),
  /** Fatal page failure for the current desktop lifetime, independent of the saved preference. */
  failure: z.string().nullable(),
  notices: z.array(islandPinSchema.extend({ kind: z.enum(["attention", "success", "error"]), occurrence: z.number().int() })),
});
export type DynamicIslandState = z.infer<typeof dynamicIslandStateSchema>;
export type IslandPin = z.infer<typeof islandPinSchema>;
export type IslandSurfaceState = "hidden" | "passive" | "interactive";

export interface DynamicIslandBridge {
  get(): Promise<DynamicIslandState>;
  onChanged(listener: (state: DynamicIslandState) => void): () => void;
  enable(enabled: boolean): Promise<void>;
  pin(pin: IslandPin, pinned: boolean): Promise<void>;
  view(resource: ResourceRef | null): void;
  /** Passive windows forward movement while clicks go to the application underneath. */
  surface(state: IslandSurfaceState): void;
  /** Preview a horizontal displacement from the saved position. Null cancels the preview. */
  drag(change: z.infer<typeof islandDragSchema>): void;
  onOffset(listener: (offset: number) => void): () => void;
  open(resource: ResourceRef): void;
  consumeOpen(): Promise<ResourceRef | null>;
  onOpen(listener: (resource: ResourceRef) => void): () => void;
}
