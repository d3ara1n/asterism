import { z } from "zod";

const fileStorage = { path: z.string(), version: z.number().int().positive() };
const workspaceStorage = { id: z.string(), version: fileStorage.version, contracts: z.array(z.string()).readonly() };
/** The function-free portion of a plugin storage declaration consumed by the business runtime. */
export const currentPluginStorageSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("json"), ...fileStorage }),
  z.object({ kind: z.literal("sqlite"), ...fileStorage }),
  z.object({ kind: z.literal("records"), ...workspaceStorage }),
  z.object({ kind: z.literal("current-data"), ...workspaceStorage }),
  z.object({ kind: z.literal("resource-state"), ...workspaceStorage, resource: z.string() }),
]);
export type CurrentPluginStorage = z.infer<typeof currentPluginStorageSchema>;
export type CurrentRecordStorage = Extract<CurrentPluginStorage, { kind: "records" }>;
export type CurrentDataStorage = Extract<CurrentPluginStorage, { kind: "current-data" }>;
export type CurrentResourceStateStorage = Extract<CurrentPluginStorage, { kind: "resource-state" }>;
export type CurrentWorkspaceStorage = CurrentRecordStorage | CurrentDataStorage | CurrentResourceStateStorage;
