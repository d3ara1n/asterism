import { z } from "zod";
import { defineCall, defineEvent } from "@asterism-app/sdk/contracts";
import { coreId } from "./core.ts";

const resourceRef = z.strictObject({ sessionId: z.string(), id: z.string(), kind: z.string() });
const source = z.strictObject({ id: z.string(), plugin: z.string().nullable(), directory: z.string().optional(), resource: resourceRef.optional() });
export const skillSourcesSchema = z.array(source.extend({
  skills: z.array(z.strictObject({
    name: z.string(),
    description: z.string(),
    directory: z.string().optional(),
    source,
    license: z.string().optional(),
    compatibility: z.string().optional(),
    metadata: z.record(z.string(), z.string()).optional(),
    "allowed-tools": z.string().optional(),
    "disable-model-invocation": z.boolean().optional(),
  })),
  issues: z.array(z.strictObject({ file: z.string(), message: z.string() })),
}));
export type SkillSource = z.infer<typeof skillSourcesSchema>[number];
export const ReadSkills = defineCall(coreId("skills.read"), { scope: "plugin", input: z.strictObject({}), output: skillSourcesSchema });
export const RefreshSkills = defineCall(coreId("skills.refresh"), { scope: "plugin", input: z.strictObject({}), output: skillSourcesSchema });
export const SkillsChanged = defineEvent(coreId("skills.changed"), { schema: skillSourcesSchema, source: "host", semantics: { kind: "snapshot", key: [] } });
/** Instructions of one source's skill package: SKILL.md without frontmatter, read at call time. Missing entries reject with skill_not_found. */
export const ReadSkillDocument = defineCall(coreId("skills.document.read"), {
  scope: "plugin", input: z.strictObject({ source: z.string(), name: z.string() }), output: z.strictObject({ text: z.string() }),
});
