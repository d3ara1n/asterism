import { z } from "zod";
import { builtin, textReadSchema } from "@asterism-app/builtin-api/contracts";
import { defineCall, jsonSchema } from "@asterism-app/sdk/contracts";

export const skillCatalogSource = builtin.name("skills");

export const skillMetadataSchema = z.object({
  name: z.string().trim().min(1),
  description: z.string().trim().min(1),
  license: z.string().trim().min(1).optional(),
  compatibility: z.string().trim().min(1).optional(),
  metadata: z.record(z.string(), z.string()).optional(),
  "allowed-tools": z.string().trim().min(1).optional(),
  "disable-model-invocation": z.boolean().optional(),
  frontmatter: z.record(z.string(), jsonSchema).optional(),
});
export type SkillMetadata = z.infer<typeof skillMetadataSchema>;

export const skillReadArgsSchema = z.strictObject({
  name: z.string().min(1).describe("Skill name from the system prompt's skill catalog or a user skill reference."),
  path: z.string().min(1).default("SKILL.md").describe("UTF-8 file path relative to the selected skill's directory. Defaults to SKILL.md; references and scripts use paths within the same skill package."),
  offset: z.number().int().positive().default(1).describe("First line to read, 1-based in the complete file. Defaults to 1."),
  limit: z.number().int().positive().max(2000).default(1000).describe("Maximum lines to read. Defaults to 1000, maximum 2000; output also has a 64 KiB limit."),
}).describe("Select a skill, a file within its package, and a line range.");
export type SkillReadArgs = z.infer<typeof skillReadArgsSchema>;

export const SkillRead = builtin.data("skill.read", textReadSchema.extend({
  name: z.string(),
  path: z.string(),
  directory: z.string().optional(),
}).describe("Selected skill file lines, optional absolute skill directory for filesystem-backed skills, total line count, and nextOffset for remaining text."));

const resourceRefSchema = z.strictObject({
  sessionId: z.string().min(1),
  id: z.string().min(1),
  kind: z.string().min(1),
});

/** Effective skills after override resolution, sorted by name, with the source each entry resolved from. */
export const SkillList = defineCall(builtin.name("skill.list"), {
  scope: "plugin",
  input: z.strictObject({ receiver: resourceRefSchema.optional() }),
  output: z.array(skillMetadataSchema.extend({
    /** Source ID: a directory path or `<plugin>:<declaration>`; plugin is null for user directories. */
    source: z.strictObject({ id: z.string(), plugin: z.string().nullable() }),
  })),
});
export type SkillEntry = z.infer<typeof SkillList.output>[number];

/** Current text of a package file of the effective skill, for the renderer's read-only preview. */
export const ReadSkillFile = defineCall(builtin.name("skill.file.read"), {
  scope: "plugin",
  input: z.strictObject({ name: z.string().min(1), path: z.string().min(1), receiver: resourceRefSchema.optional() }),
  output: z.strictObject({ text: z.string() }),
});

const skillIssueSchema = z.strictObject({ file: z.string(), message: z.string() });
export type SkillIssue = z.infer<typeof skillIssueSchema>;

export const SkillRefresh = builtin.data("skill.refresh", z.strictObject({
  count: z.number().int().nonnegative(),
  issues: z.array(skillIssueSchema),
}).describe("Number of skills in the rebuilt catalog and discovery issues by file."));
