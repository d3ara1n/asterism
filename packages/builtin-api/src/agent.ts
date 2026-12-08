import { defineCreation, defineAction, defineCall } from "@asterism-app/sdk/contracts";
import { z } from "zod";
import { builtin } from "./identity.ts";
import { agentInputPartsSchema } from "./input.ts";
import { agentSelectionSchema } from "./configuration.ts";
import { agentMessageSenderSchema } from "./messaging.ts";

/** Agents are ordinary resources: creation events record only identity; mutable data such as model selection belongs to private resource state. */
export const Agent = builtin.resource("agent", z.object({}));
/** Factory default Agent configuration; the user-selected default is exposed by AgentServices.defaultAgentId. */
export const defaultAgentPreset = "general";
/** Pending input is delivered at request or turn boundaries; execution starts immediately when idle. */
export const agentInputModeSchema = z.enum(["steer", "follow"]);
/** Submissions and drafts share a 16-character Nano ID identity. */
export const submissionIdSchema = z.string().regex(/^[A-Za-z0-9_-]{16}$/u);
export const sessionResourcesSchema = z.strictObject({
  directories: z.array(z.string().min(1).max(4096)).max(16).optional(),
  web: z.boolean().optional(),
  terminal: z.boolean().optional(),
  mcp: z.boolean().optional(),
  subagents: z.boolean().optional(),
});
export type SessionResources = z.infer<typeof sessionResourcesSchema>;
export const StartAgentSession = defineCall(builtin.name("session.start"), {
  scope: "plugin", input: z.strictObject({ submissionId: submissionIdSchema, selection: agentSelectionSchema,
    /** Initial user message; omitted starts an assembled workspace without sending a message. */
    parts: agentInputPartsSchema.optional(),
    /** Optional resources to create and link to the starting Agent inside the same session transaction. */
    resources: sessionResourcesSchema.optional(),
    /** Host folder for the new session; null leaves it without a folder. */
    folderId: z.string().uuid().nullable() }),
  output: z.strictObject({ sessionId: z.string().min(1) }),
});
/** title is optional; when omitted, the creation entry point generates a random display name. */
export const agentCreateSchema = z.strictObject({
  selection: agentSelectionSchema,
  title: z.string().trim().min(1).max(160).optional().describe("Display title for the new Agent. When omitted, a random adjective-and-noun name such as HardStone is generated."),
}).describe("Agent configuration and title.");

export const CreateAgent = defineCreation(Agent, { id: builtin.name("agent.create"), schema: agentCreateSchema });
export const SubmitAgentInput = defineAction(Agent, {
  id: builtin.name("agent.submit"),
  schema: z.strictObject({
    submissionId: submissionIdSchema, parts: agentInputPartsSchema, mode: agentInputModeSchema,
    sender: agentMessageSenderSchema.default({ kind: "user" }),
  }),
});
export type SubmitAgentInputData = z.infer<typeof SubmitAgentInput.schema>;
export const ContinueAgent = defineAction(Agent, { id: builtin.name("agent.continue"), schema: z.strictObject({}) });
export const ConfigureAgent = defineAction(Agent, {
  id: builtin.name("agent.configure"), schema: z.strictObject({ selection: agentSelectionSchema }),
});
export const CancelAgent = defineAction(Agent, { id: builtin.name("agent.cancel"), schema: z.strictObject({}) });
