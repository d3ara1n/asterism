import { z } from "zod";
import { defineCall, defineCreation, defineImplementation, defineTool, jsonSchema, uiTextSchema } from "@asterism-app/sdk/contracts";
import { builtin } from "@asterism-app/builtin-api/contracts";

export const SessionManager = builtin.resource("session-manager", z.strictObject({}));
export const CreateSessionManager = defineCreation(SessionManager, {
  id: builtin.name("session-manager.create"),
  schema: z.strictObject({}).describe("No parameters."),
});

export const sessionLifecycleSchema = z.enum(["active", "sleeping", "archived"]);
export const recordLevelSchema = z.enum(["primary", "detail", "omit"]);

export const workspaceFolderSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  color: z.string(),
  createdAt: z.string(),
});

export const managedSessionSummarySchema = z.strictObject({
  id: z.string(),
  title: z.string(),
  folderId: z.string().nullable(),
  lifecycle: sessionLifecycleSchema,
  completed: z.boolean(),
  keepAwake: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
  lastOpenedAt: z.string(),
  archivedAt: z.string().nullable(),
  busy: z.boolean(),
  watching: z.boolean(),
});

export const managedSessionDetailsSchema = managedSessionSummarySchema.extend({
  cursor: z.string().nullable(),
  timelineCount: z.number().int().nonnegative(),
  totalCount: z.number().int().nonnegative(),
  branchCount: z.number().int().nonnegative(),
  rewound: z.boolean(),
  resources: z.array(z.strictObject({ id: z.string(), kind: z.string(), title: z.string() })),
  links: z.array(z.strictObject({ resourceId: z.string(), receiverId: z.string() })),
  contracts: z.array(z.strictObject({ id: z.string(), timelineCount: z.number().int().nonnegative(), totalCount: z.number().int().nonnegative() })),
});

const sourceSchema = z.strictObject({
  plugin: z.string(),
  resource: z.strictObject({ sessionId: z.string(), id: z.string(), kind: z.string() }).nullable(),
}).nullable();

export const managedRecordSummarySchema = z.strictObject({
  id: z.string(),
  sessionId: z.string(),
  parentId: z.string().nullable(),
  sequence: z.number().int().positive(),
  createdAt: z.string(),
  contract: z.strictObject({ id: z.string() }),
  source: sourceSchema,
  group: z.string().optional(),
  pending: z.boolean().optional(),
  level: recordLevelSchema,
  sourceTitle: z.string().nullable(),
});

export const truncatedFieldSchema = z.strictObject({
  path: z.string(),
  length: z.number().int().nonnegative(),
  shown: z.number().int().nonnegative(),
});

export const managedRecordDetailSchema = managedRecordSummarySchema.extend({
  context: z.strictObject({ text: z.string(), recipient: z.string().nullable() }).nullable(),
  data: jsonSchema,
  truncatedPaths: z.array(truncatedFieldSchema),
});

export const managedRecordFieldSliceSchema = z.strictObject({
  sessionId: z.string(),
  recordId: z.string(),
  path: z.string(),
  totalLength: z.number().int().nonnegative(),
  offset: z.number().int().nonnegative(),
  text: z.string(),
  hasMore: z.boolean(),
  nextOffset: z.number().int().nonnegative().nullable(),
});

export const SessionManagerView = builtin.data("session-manager.card", z.strictObject({
  current: z.strictObject({
    id: z.string(),
    title: z.string(),
    folderName: z.string().nullable(),
    lifecycle: sessionLifecycleSchema,
    completed: z.boolean(),
    keepAwake: z.boolean(),
    busy: z.boolean(),
    timelineCount: z.number().int().nonnegative(),
    totalCount: z.number().int().nonnegative(),
    branchCount: z.number().int().nonnegative(),
    rewound: z.boolean(),
    resourceCount: z.number().int().nonnegative(),
  }),
  counts: z.strictObject({
    active: z.number().int().nonnegative(),
    sleeping: z.number().int().nonnegative(),
    archived: z.number().int().nonnegative(),
    folders: z.number().int().nonnegative(),
  }),
}));
export type SessionManagerCardData = z.infer<typeof SessionManagerView.schema>;

export const RefreshSessionManager = defineCall(builtin.name("session-manager.refresh"), {
  scope: "object",
  input: z.strictObject({}),
  output: SessionManagerView.schema,
});

const sessionIdSchema = z.string().min(1).describe("Session ID from session_list, session_search, Session Manager inspection, or a decoded session: reference.");
const optionalSessionTarget = z.union([z.null(), z.strictObject({ sessionId: sessionIdSchema })])
  .describe("Pass null to target the current session, or { sessionId } to target any session in the workspace (including sleeping or archived sessions).");
const explicitOtherSessionTarget = z.strictObject({ sessionId: sessionIdSchema })
  .describe("Target session ID. The current session is protected and cannot be modified through its own Session Manager.");
const nullTarget = z.null().describe("Select this Session Manager resource.");

export const SessionListResult = builtin.data("session-manager.list", z.strictObject({
  currentSessionId: z.string(),
  folders: z.array(workspaceFolderSchema),
  sessions: z.array(managedSessionSummarySchema),
}).describe("Current session ID, workspace folders, and matching session summaries."));

export const SessionList = defineImplementation({
  ...SessionListResult,
  resource: SessionManager,
  targetSchema: nullTarget,
  effect: "read",
  execution: "parallel",
  tool: defineTool({
    id: builtin.name("session-manager.tool.list"),
    name: "session_list",
    description: "List workspace sessions and folders with lifecycle, completion, keep-awake, and activity status.",
    guidelines: [
      "Filter by lifecycles, folderId (pass null for sessions without a folder), completed, keepAwake, or title query.",
    ],
    argsSchema: z.strictObject({
      lifecycles: z.array(sessionLifecycleSchema).min(1).optional().describe("Filter by lifecycle states: active, sleeping, or archived. Defaults to all."),
      folderId: z.string().min(1).nullable().optional().describe("Filter by folder ID, or null for sessions with no folder. Omit for all folders."),
      completed: z.boolean().optional().describe("Filter by completion status."),
      keepAwake: z.boolean().optional().describe("Filter by keep-awake flag."),
      query: z.string().max(200).optional().describe("Case-insensitive substring match against session titles."),
      limit: z.number().int().min(1).max(200).optional().describe("Maximum sessions to return. Defaults to 50."),
    }).describe("Optional session listing filters."),
  }),
});

export const SessionInspectResult = builtin.data("session-manager.inspect", z.strictObject({
  isCurrentSession: z.boolean(),
  folderName: z.string().nullable(),
  session: managedSessionDetailsSchema,
}).describe("Session metadata, active timeline resources, directed links, and record contract counts."));

export const SessionInspect = defineImplementation({
  ...SessionInspectResult,
  resource: SessionManager,
  targetSchema: optionalSessionTarget,
  effect: "read",
  execution: "parallel",
  tool: defineTool({
    id: builtin.name("session-manager.tool.inspect"),
    name: "session_inspect",
    description: "Inspect a session's metadata, active timeline resources, links, and record contract counts.",
    guidelines: [
      "Use null target to inspect the current session, or specify a sessionId for any session in the workspace.",
      "Use the returned contract counts and resource IDs to filter session_history or session_search.",
    ],
    argsSchema: z.strictObject({}).describe("No operation arguments."),
  }),
});

export const SessionHistoryResult = builtin.data("session-manager.history", z.strictObject({
  sessionId: z.string(),
  cursor: z.string().nullable(),
  items: z.array(managedRecordSummarySchema),
  totalMatched: z.number().int().nonnegative(),
  truncated: z.boolean(),
}).describe("Paged read-only record metadata matching the selected scope and filters."));

export const SessionHistory = defineImplementation({
  ...SessionHistoryResult,
  resource: SessionManager,
  targetSchema: optionalSessionTarget,
  effect: "read",
  execution: "parallel",
  tool: defineTool({
    id: builtin.name("session-manager.tool.history"),
    name: "session_history",
    description: "Browse read-only historical record metadata for a session without loading full record bodies.",
    guidelines: [
      "Records are classified by contract-declared preview levels: primary (main content), detail (tool calls and secondary changes), and omit (thinking and structural workbench events).",
      "Defaults to scope='timeline', levels=['primary', 'detail'], edge='last', limit=50. Pass returned record IDs to session_read_records to inspect full data.",
      "Use from/before with record IDs in the selected scope to page through older or newer records.",
    ],
    argsSchema: z.strictObject({
      scope: z.enum(["timeline", "session"]).default("timeline").describe("'timeline' reads only the active path to the session cursor; 'session' includes all branches."),
      levels: z.array(recordLevelSchema).min(1).optional().describe("Filter by record preview levels. Defaults to ['primary', 'detail']."),
      contracts: z.array(z.string().min(1)).min(1).optional().describe("Filter by exact record contract IDs."),
      group: z.string().nullable().optional().describe("Filter by a record group returned by history or search, such as a Reactor run ID. Null selects ungrouped records; omission includes all groups."),
      source: z.string().min(1).nullable().optional().describe("Filter by emitting resource ID, or null for records without an emitting resource."),
      from: z.string().min(1).optional().describe("Inclusive lower boundary record ID within the selected scope."),
      before: z.string().min(1).optional().describe("Exclusive upper boundary record ID within the selected scope."),
      edge: z.enum(["first", "last"]).default("last").describe("Select the earliest ('first') or most recent ('last') matching records while preserving append order."),
      limit: z.number().int().min(1).max(200).optional().describe("Maximum records to return. Defaults to 50."),
    }).describe("History scope, preview level filters, boundaries, and page selection."),
  }),
});

export const SessionReadRecordsResult = builtin.data("session-manager.read-records", z.discriminatedUnion("mode", [
  z.strictObject({
    mode: z.literal("records"),
    sessionId: z.string(),
    records: z.array(managedRecordDetailSchema),
  }),
  z.strictObject({
    mode: z.literal("field"),
    slice: managedRecordFieldSliceSchema,
  }),
]).describe("Bounded record payloads with truncation metadata, or a requested character slice of one field."));

export const SessionReadRecords = defineImplementation({
  ...SessionReadRecordsResult,
  resource: SessionManager,
  targetSchema: optionalSessionTarget,
  effect: "read",
  execution: "parallel",
  tool: defineTool({
    id: builtin.name("session-manager.tool.read-records"),
    name: "session_read_records",
    description: "Read raw historical record payloads from a session, or continue reading a truncated field by JSON path.",
    guidelines: [
      "Supply recordIds (up to 20) to read full record data with bounded string truncation; any truncated string reports its jsonPath and full length in truncatedPaths.",
      "To read further into a truncated field, supply recordId and fieldPath with optional offset and limit.",
    ],
    argsSchema: z.strictObject({
      recordIds: z.array(z.string().min(1)).min(1).max(20).optional().describe("Record IDs to read from the target session."),
      recordId: z.string().min(1).optional().describe("Single record ID when reading a field slice via fieldPath."),
      fieldPath: z.string().min(1).optional().describe("JSON path reported in truncatedPaths or search matches (for example block.text or parts[0].text)."),
      offset: z.number().int().min(0).optional().describe("Character offset when reading a field slice. Defaults to 0."),
      limit: z.number().int().min(1).max(32_000).optional().describe("Maximum characters to return for a field slice. Defaults to 4000."),
      maxStringLength: z.number().int().min(32).max(32_000).optional().describe("Maximum characters per string field in record mode. Defaults to 2000."),
      maxTotalChars: z.number().int().min(256).max(128_000).optional().describe("Total string character budget across returned records. Defaults to 16000."),
    }).refine(
      args => (args.recordIds !== undefined && args.recordId === undefined && args.fieldPath === undefined)
        || (args.recordIds === undefined && args.recordId !== undefined && args.fieldPath !== undefined),
      "Specify either recordIds to read records, or both recordId and fieldPath to read a field slice.",
    ).describe("Record IDs for bounded payload reading, or recordId plus fieldPath for field slicing."),
  }),
});

export const sessionSearchMatchSchema = z.strictObject({
  sessionId: z.string(),
  sessionTitle: z.string(),
  lifecycle: sessionLifecycleSchema,
  recordId: z.string(),
  sequence: z.number().int().positive(),
  createdAt: z.string(),
  contract: z.string(),
  level: recordLevelSchema,
  source: sourceSchema,
  group: z.string().optional(),
  sourceTitle: z.string().nullable(),
  jsonPath: z.string(),
  snippet: z.string(),
});

export const SessionSearchResult = builtin.data("session-manager.search", z.strictObject({
  matches: z.array(sessionSearchMatchSchema),
  sessionsSearched: z.number().int().nonnegative(),
  recordsScanned: z.number().int().nonnegative(),
  truncated: z.boolean(),
}).describe("Bounded matching snippets across searched sessions with record IDs and JSON paths."));

export const SessionSearch = defineImplementation({
  ...SessionSearchResult,
  resource: SessionManager,
  targetSchema: nullTarget,
  effect: "read",
  execution: "parallel",
  tool: defineTool({
    id: builtin.name("session-manager.tool.search"),
    name: "session_search",
    description: "Search persisted record content across one or more sessions and return bounded matching snippets.",
    guidelines: [
      "Defaults to scope='timeline' and levels=['primary'] so searches prioritize main session content over thinking, tool noise, and structural events.",
      "Include 'detail' or 'omit' in levels to search tool outputs, secondary changes, thinking, or workbench events.",
      "Returns recordId and jsonPath for each match; pass them to session_read_records to read surrounding data.",
    ],
    argsSchema: z.strictObject({
      query: z.string().min(1).max(500).describe("Text or regular expression pattern to search for across string values in record data."),
      sessionIds: z.array(z.string().min(1)).min(1).max(100).optional().describe("Restrict search to specific session IDs. Omit to search across the workspace."),
      lifecycles: z.array(sessionLifecycleSchema).min(1).optional().describe("Restrict search by session lifecycle states."),
      folderId: z.string().min(1).nullable().optional().describe("Restrict search to one folder ID, or null for sessions without a folder."),
      scope: z.enum(["timeline", "session"]).default("timeline").describe("'timeline' searches only active paths; 'session' searches all branches."),
      levels: z.array(recordLevelSchema).min(1).optional().describe("Record preview levels to search. Defaults to ['primary']."),
      contracts: z.array(z.string().min(1)).min(1).optional().describe("Restrict search to exact record contract IDs."),
      group: z.string().nullable().optional().describe("Filter by a record group returned by history or search, such as a Reactor run ID. Null selects ungrouped records; omission includes all groups."),
      source: z.string().min(1).nullable().optional().describe("Restrict search to one emitting resource ID, or null for host records."),
      caseSensitive: z.boolean().optional().describe("Perform case-sensitive matching. Defaults to false."),
      regex: z.boolean().optional().describe("Interpret query as a JavaScript regular expression. Defaults to false."),
      limit: z.number().int().min(1).max(100).optional().describe("Maximum matches to return. Defaults to 20."),
    }).describe("Query pattern, session filters, history scope, and preview level filters."),
  }),
});

export const SessionStateResult = builtin.data("session-manager.set-state", z.strictObject({
  session: managedSessionSummarySchema,
}).describe("Updated session summary after state change."));

export const SessionSetState = defineImplementation({
  ...SessionStateResult,
  resource: SessionManager,
  targetSchema: explicitOtherSessionTarget,
  effect: "write",
  execution: "sequential",
  tool: defineTool({
    id: builtin.name("session-manager.tool.set-state"),
    name: "session_set_state",
    description: "Update explicit state flags or folder membership for another non-archived session without writing to its history.",
    guidelines: [
      "Supports completed, keepAwake, and folderId (pass null to remove from its folder).",
      "Rejects the current session and archived sessions.",
    ],
    argsSchema: z.strictObject({
      completed: z.boolean().optional().describe("Mark the session completed or incomplete."),
      keepAwake: z.boolean().optional().describe("Enable or disable keep-awake to prevent automatic sleep."),
      folderId: z.string().min(1).nullable().optional().describe("Move the session into an existing folder ID, or pass null to leave it without a folder."),
    }).refine(
      args => args.completed !== undefined || args.keepAwake !== undefined || args.folderId !== undefined,
      "At least one of completed, keepAwake, or folderId must be provided.",
    ).describe("Explicit session state updates to apply."),
  }),
});

export const SessionArchiveResult = builtin.data("session-manager.archive", z.discriminatedUnion("archived", [
  z.strictObject({
    archived: z.literal(true),
    session: managedSessionSummarySchema,
  }),
  z.strictObject({
    archived: z.literal(false),
    busy: z.boolean(),
    watching: z.boolean(),
    warnings: z.array(z.strictObject({ objectId: z.string(), title: z.string(), warning: uiTextSchema })),
  }),
]).describe("Archive outcome: updated archived session summary, or blocking active-work warnings."));

export const SessionArchive = defineImplementation({
  ...SessionArchiveResult,
  resource: SessionManager,
  targetSchema: explicitOtherSessionTarget,
  effect: "write",
  execution: "sequential",
  tool: defineTool({
    id: builtin.name("session-manager.tool.archive"),
    name: "session_archive",
    description: "Archive another active or sleeping session into the recycle bin without modifying its history.",
    guidelines: [
      "Rejects the current session and sessions that are already archived.",
      "For an active session with busy work or live resource disposal warnings, archive returns archived=false with the warnings unless force=true is explicitly passed.",
    ],
    argsSchema: z.strictObject({
      force: z.boolean().optional().describe("Proceed with archiving an active session even when busy work or live resource warnings are present. Defaults to false."),
    }).describe("Optional force confirmation flag."),
  }),
});

export const SessionRestoreResult = builtin.data("session-manager.restore", z.strictObject({
  session: managedSessionSummarySchema,
}).describe("Restored active session summary."));

export const SessionRestore = defineImplementation({
  ...SessionRestoreResult,
  resource: SessionManager,
  targetSchema: explicitOtherSessionTarget,
  effect: "write",
  execution: "sequential",
  tool: defineTool({
    id: builtin.name("session-manager.tool.restore"),
    name: "session_restore",
    description: "Restore another archived session from the recycle bin and reattach its resources.",
    guidelines: [
      "Rejects non-archived sessions and the current session.",
    ],
    argsSchema: z.strictObject({}).describe("No operation arguments."),
  }),
});
