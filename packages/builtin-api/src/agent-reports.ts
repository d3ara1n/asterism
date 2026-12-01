import { defaultToolModel, fileRefSchema, type Json, type ToolModelOutput } from "@asterism-app/sdk/contracts";
import { z } from "zod";

export const agentChangeReportType = "asterism.builtin/change";

const changeEndpoint = z.strictObject({
  /** Resource-defined; the empty location names the resource itself. */
  location: z.string().max(4096),
  digest: z.string().regex(/^[a-f0-9]{64}$/u).nullable(),
});

/** A confirmed change to one item. Resource locations are interpreted by the resource, not by the patch headers. */
export const agentChangeReportSchema = z.strictObject({
  type: z.literal(agentChangeReportType),
  resource: z.strictObject({ ref: fileRefSchema.shape.source, title: z.string() }).optional(),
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

/** Extend an object result schema with optional reports for builtin Agent history. */
export function withAgentReports<S extends z.ZodRawShape>(schema: z.ZodObject<S>) {
  const extended = schema.extend({
    agentReports: z.array(agentChangeReportSchema).optional().describe("Confirmed changes for the built-in Agent's turn history."),
  });
  // Zod creates a new schema identity on extend; tool declarations still need the original result description.
  return schema.description === undefined ? extended : extended.describe(schema.description);
}

/** Plug into a tool's toModel so reports remain in history data but not in model output. */
export function agentReportToModel<D extends { agentReports?: AgentChangeReport[] }>(
  project?: (data: Omit<D, "agentReports">, reports: readonly AgentChangeReport[]) => ToolModelOutput,
): (data: D) => ToolModelOutput {
  return ({ agentReports, ...data }) => project ? project(data, agentReports ?? []) : defaultToolModel(data as Json);
}
