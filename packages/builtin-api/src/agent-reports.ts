import { defaultToolModel, fileRefSchema, type Json, type ToolModelOutput } from "@asterism-app/sdk/contracts";
import { z } from "zod";

export const agentChangeReportType = "asterism.builtin/change";
export const agentSentReportType = "asterism.builtin/sent";
export const agentScheduledReportType = "asterism.builtin/scheduled";

const reportResource = z.strictObject({ ref: fileRefSchema.shape.source, title: z.string() }).optional();

const changeEndpoint = z.strictObject({
  /** Resource-defined; the empty location names the resource itself. */
  location: z.string().max(4096),
  digest: z.string().regex(/^[a-f0-9]{64}$/u).nullable(),
});

/** A confirmed change to one item. Resource locations are interpreted by the resource, not by the patch headers. */
export const agentChangeReportSchema = z.strictObject({
  type: z.literal(agentChangeReportType),
  resource: reportResource,
  before: changeEndpoint.nullable(),
  after: changeEndpoint.nullable(),
  patch: z.discriminatedUnion("format", [
    z.strictObject({ format: z.literal("unified"), text: z.string() }),
    z.strictObject({ format: z.literal("unavailable") }),
  ]),
}).refine(report => (report.before !== null || report.after !== null) && (report.patch.format !== "unified"
  || (report.before?.digest !== null && report.after?.digest !== null)),
"A text patch requires a content digest for each existing endpoint.");

export type AgentChangeReport = z.infer<typeof agentChangeReportSchema>;

/** One send accepted by its destination, not evidence of reading or processing. */
export const agentSentReportSchema = z.strictObject({
  type: z.literal(agentSentReportType),
  resource: reportResource,
  /** Display name when the destination is addressed through the resource, rather than being the resource itself. */
  recipient: z.string().optional(),
  /** The platform's first confirmed message, if available. One send can produce multiple messages. */
  messageId: z.string().min(1).optional(),
});
export type AgentSentReport = z.infer<typeof agentSentReportSchema>;

/** A newly established trigger, not a claim that it is still pending or has fired. */
export const agentScheduledReportSchema = z.strictObject({
  type: z.literal(agentScheduledReportType),
  resource: reportResource,
  nextAt: z.number().int().min(0).max(8_640_000_000_000_000),
  message: z.string(),
});
export type AgentScheduledReport = z.infer<typeof agentScheduledReportSchema>;

export const agentReportSchema = z.discriminatedUnion("type", [agentChangeReportSchema, agentSentReportSchema, agentScheduledReportSchema]);
export type AgentReport = z.infer<typeof agentReportSchema>;

/** Extend an object result schema with optional reports for builtin Agent history. */
export function withAgentReports<S extends z.ZodRawShape, R extends z.ZodType<AgentReport> = typeof agentReportSchema>(
  schema: z.ZodObject<S>, report?: R,
) {
  const extended = schema.extend({
    agentReports: z.array((report ?? agentReportSchema) as R).optional().describe("Confirmed facts for the built-in Agent's turn history."),
  });
  // Zod creates a new schema identity on extend; tool declarations still need the original result description.
  return schema.description === undefined ? extended : extended.describe(schema.description);
}

/** Plug into a tool's toModel so reports remain in history data but not in model output. */
export function agentReportToModel<D extends { agentReports?: AgentReport[] }>(
  project?: (data: Omit<D, "agentReports">, reports: NonNullable<D["agentReports"]> | readonly []) => ToolModelOutput,
): (data: D) => ToolModelOutput {
  return ({ agentReports, ...data }) => project ? project(data, agentReports ?? []) : defaultToolModel(data as Json);
}
