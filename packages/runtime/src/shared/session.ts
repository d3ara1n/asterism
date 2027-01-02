import { z } from "zod";
import type { LivePatch } from "./live-patch.ts";
import {
  resourceCallSchema, contractReferenceSchema, toolInvocationSchema, toolCallInputSchema, toolInputDraftSchema,
  toolRunningResultSchema, uiTextSchema,
} from "@asterism-app/sdk/contracts";
import { jsonSchema } from "./model.ts";
import { pointSchema, workbenchCommands, workbenchSnapshotSchema, type WorkbenchLayout, type WorkbenchSnapshot } from "./workbench.ts";
import { templateCommands, templateObjectSummarySchema } from "./templates.ts";

const id = z.string().min(1).max(160);
/** Origin: null means software itself; otherwise the host stamps plugin from the write channel and resource is the validated emitting resource. Shared by records and events. */
export const sourceSchema = z.strictObject({ plugin: id, resource: z.strictObject({ sessionId: id, id, kind: id }).nullable() }).nullable();
/**
 * Session tree nodes are generic records: contract identity, host-stamped origin, and opaque payload; the host does not interpret data.
 * Non-null model projects text to recipient (null means all executors); every record enters the path and advances the cursor.
 */
export const sessionNodeSchema = z.strictObject({
  id, sessionId: id, parentId: id.nullable(), createdAt: z.string(), source: sourceSchema,
  contract: id, data: jsonSchema, model: z.string().nullable(), recipient: id.nullable(),
  group: z.string().optional(), pending: z.boolean().optional(),
});
export type SessionNode = z.infer<typeof sessionNodeSchema>;
export const sessionNodeInfoSchema = sessionNodeSchema.omit({ data: true, model: true, recipient: true }).extend({ sequence: z.number().int().positive() });
export type SessionNodeInfo = z.infer<typeof sessionNodeInfoSchema>;
export type NewNode = Omit<SessionNode, "id" | "sessionId" | "parentId" | "createdAt">;

// ---- Session capability interfaces ----
const uuid = z.string().uuid();
export const sessionCommandSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("resources.read"), sessionId: id }),
  z.strictObject({ type: z.literal("preview"), sessionId: id }),
  // Open holds user attention; watch observes an existing active session only.
  z.strictObject({ type: z.literal("open"), sessionId: id }),
  z.strictObject({ type: z.literal("watch"), sessionId: id }),
  z.strictObject({ type: z.literal("unwatch"), sessionId: id }),
  z.strictObject({ type: z.literal("records.read"), sessionId: id, ids: z.array(id) }),
  // Exit prompts read current instance state at confirmation time without entering projections or triggering reprojection on changes. Omitted objectIds selects all current-path objects.
  z.strictObject({ type: z.literal("disposal.warnings"), sessionId: id, objectIds: z.array(id).max(1000).optional() }),
  z.strictObject({ type: z.literal("select"), sessionId: id, nodeId: id.nullable() }),
  // Session titles belong to the host independently of plugin naming policies.
  z.strictObject({ type: z.literal("rename"), sessionId: id, title: z.string().max(160).refine(value => value.trim().length > 0) }),
  // Archival: clean all session objects before marking archive time; subsequent business reads treat the session as absent.
  z.strictObject({ type: z.literal("archive"), sessionId: id }),
  // Restoration clears archive and sleep times, refreshes the open time, and makes objects available again.
  z.strictObject({ type: z.literal("restore"), sessionId: id }),
  // Resource card behavior entry: route by object type to resource controllers, whose modules validate command.
  z.strictObject({ type: z.literal("resource.command"), sessionId: id, objectId: id, command: resourceCallSchema, contentScopeId: uuid.optional() }),
  // Add resources to the workbench; the resource module validates input. Omitted position uses backend placement; linkToId atomically links the created resource to a receiver.
  z.strictObject({ type: z.literal("resource.create"), sessionId: id, kind: id, creation: contractReferenceSchema, input: jsonSchema, position: pointSchema.optional(),
    linkToId: id.optional(),
    /** Request identity, usable for cancellation during preparation. */
    requestId: uuid.optional(), contentScopeId: uuid.optional() }),
  // Cancel creations still preparing; requests already in transactions or absent are unaffected.
  z.strictObject({ type: z.literal("resource.create.cancel"), sessionId: id, requestId: uuid }),
  ...workbenchCommands,
  ...templateCommands,
]);
export type SessionCommand = z.infer<typeof sessionCommandSchema>;
export type SessionMutation = Exclude<SessionCommand, { type: "resources.read" | "preview" | "open" | "watch" | "unwatch" | "records.read" | "disposal.warnings" | `template.${string}` }>;
/** Runtime-only output projection without parent pointers, outside selectable history nodes. */
const liveBase = { id, objectId: id, group: z.string().optional(), responseId: id, ordinal: z.number().int().nonnegative() };
export const liveBlockSchema = z.discriminatedUnion("kind", [
  z.strictObject({ ...liveBase, kind: z.literal("text"), text: z.string(), endedAt: z.number().nonnegative().nullable() }),
  z.strictObject({ ...liveBase, kind: z.literal("thinking"), text: z.string(), startedAt: z.number().nonnegative(), endedAt: z.number().nonnegative().nullable() }),
  z.strictObject({ ...liveBase, kind: z.literal("toolcall"), name: id, input: toolCallInputSchema.nullable(),
    draft: toolInputDraftSchema.nullable(), state: z.enum(["input", "ready", "executing"]),
    invocation: toolInvocationSchema.nullable(), result: toolRunningResultSchema.nullable() }),
]);
export type LiveBlock = z.infer<typeof liveBlockSchema>;
/** Uses the same ordered delivery channel as data updates. */
export const sessionProgressSchema = z.strictObject({
  /** Temporary output from active executors, attributed to emitting objects. */
  live: z.array(liveBlockSchema),
  /** Resource holds depending on the current timeline path, not resource business execution state. */
  busyObjectIds: z.array(id),
  /** Creation preparation and resource retirement prevent history movement. */
  timelineBusy: z.boolean(),
});
export type SessionProgress = z.infer<typeof sessionProgressSchema>;
/** Deliver current data when opening sessions, then apply changes directly. */
export const sessionDataSchema = z.strictObject({
  sessionId: id, title: z.string(), cursor: id.nullable(),
  nodes: z.array(sessionNodeInfoSchema),
  pending: z.array(sessionNodeSchema),
  workbench: workbenchSnapshotSchema, progress: sessionProgressSchema,
});
export type SessionData = z.infer<typeof sessionDataSchema>;
export const sessionPreviewObjectSchema = z.strictObject({ id, kind: id, title: z.string() });
export type SessionPreviewObject = z.infer<typeof sessionPreviewObjectSchema>;
/** Read-only summary of a session at its execution cursor, readable without waking sleeping runtime objects. */
export const sessionPreviewSchema = z.strictObject({
  sessionId: id,
  objects: z.array(sessionPreviewObjectSchema),
  recent: z.array(sessionNodeSchema),
  resourceTitles: z.record(z.string(), z.string()),
  timelineCount: z.number().int().nonnegative(),
  totalCount: z.number().int().nonnegative(),
  branchCount: z.number().int().nonnegative(),
  rewound: z.boolean(),
});
export type SessionPreview = z.infer<typeof sessionPreviewSchema>;
export const sessionReplySchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("template.source"), objects: z.array(templateObjectSummarySchema) }),
  z.strictObject({ kind: z.literal("template.saved"), templateId: uuid }),
  z.strictObject({ kind: z.literal("template.renamed") }),
  z.strictObject({ kind: z.literal("template.deleted") }),
  z.strictObject({ kind: z.literal("resources"), objects: z.array(sessionPreviewObjectSchema) }),
  z.strictObject({ kind: z.literal("preview"), preview: sessionPreviewSchema }),
  z.strictObject({ kind: z.literal("records"), nodes: z.array(sessionNodeSchema) }),
  z.strictObject({ kind: z.literal("accepted"), sessionId: id }),
  z.strictObject({ kind: z.literal("resource.created"), sessionId: id, objectId: id }),
  z.strictObject({ kind: z.literal("warnings"), warnings: z.array(z.strictObject({ objectId: id, title: z.string(), warning: uiTextSchema })) }),
]);
export type SessionReply = z.infer<typeof sessionReplySchema>;
const errorCode = z.string().min(1);
export const sessionResultSchema = z.discriminatedUnion("ok", [
  z.strictObject({ ok: z.literal(true), reply: sessionReplySchema }),
  z.strictObject({ ok: z.literal(false), error: z.strictObject({ code: errorCode, message: z.string(), display: uiTextSchema.optional() }) }),
]);
export type SessionResult = z.infer<typeof sessionResultSchema>;
/** Session changes pushed in backend order; runtime is trusted and receivers do not revalidate. */
export type SessionChanged =
  /** Wake and restore begin a new observation lifetime after the previous watches were released. */
  | { kind: "session.lifecycle"; sessionId: string; reactivated?: true }
  /** Unwatched sessions have no projected workbench; changes to the saved resource list still invalidate previews. */
  | { kind: "session.resources"; sessionId: string }
  /** Records were appended or completed in any session, watched or not; carries identity only. */
  | { kind: "session.committed"; sessionId: string }
  /** Non-watching pages invalidate previews without receiving history. An absent roster means no roster update. */
  | { kind: "session.catalog"; sessionId: string; origin: "session.snapshot" | "session.changed"; objects?: SessionPreviewObject[] }
  | { kind: "session.snapshot"; sessionId: string; data: SessionData }
  | { kind: "session.changed"; sessionId: string; nodes: SessionNode[]; cursor: string | null; title: string;
      completed?: SessionNode[]; objects: WorkbenchSnapshot["objects"]; workbench?: WorkbenchSnapshot; layout?: WorkbenchLayout }
  /** live is incremental relative to the last delivery; null means streaming text is unchanged. */
  | { kind: "session.progress"; sessionId: string; busyObjectIds: string[]; timelineBusy: boolean; live: LivePatch | null };
export interface SessionBridge {
  execute(command: SessionCommand): Promise<SessionResult>;
  onChanged(listener: (event: SessionChanged) => void): () => void;
}
