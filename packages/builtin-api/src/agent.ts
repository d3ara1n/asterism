import { defineCreation, defineAction, defineEntry, defineHeadlessCommand } from "@asterism-app/sdk/contracts";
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
  creations: z.array(z.string().min(1).max(128)).max(32).optional(),
});
export type SessionResources = z.infer<typeof sessionResourcesSchema>;
const entryMessages = builtin.messages("en", {
  entryTitle: { id: "home.entryTitle", defaultMessage: "Agent conversation" },
  runCommandTitle: { id: "headless.runConversationTitle", defaultMessage: "Run Agent conversation" },
});
const conversationInputSchema = z.strictObject({
  submissionId: submissionIdSchema.optional(),
  selection: agentSelectionSchema.optional(),
  /** Initial user message; omitted starts an assembled workspace without sending a message. */
  parts: agentInputPartsSchema.optional(),
  /** Shorthand plain text first message when parts is omitted. */
  prompt: z.string().min(1).optional(),
  /** Optional resources to create and link to the starting Agent inside the same session transaction. */
  resources: sessionResourcesSchema.optional(),
  /** Host folder for the new session; null or omitted leaves it without a folder. */
  folderId: z.string().uuid().nullable().optional(),
});
export const ConversationEntry = defineEntry(builtin.name("conversation"), {
  title: entryMessages.entryTitle,
  description: "Assemble and open a built-in Agent session with optional initial directories, resources, and first message.",
  input: conversationInputSchema,
  output: z.strictObject({
    sessionId: z.string().min(1),
    agentId: z.string().min(1),
    status: z.enum(["opened", "started"]),
  }),
});
export const RunConversationCommand = defineHeadlessCommand(builtin.name("conversation.run"), {
  kind: "task",
  title: entryMessages.runCommandTitle,
  description: "Open a built-in Agent session, run the initial turn to completion, and return the assistant text.",
  input: conversationInputSchema.extend({
    /** Allow requiresInteraction tools (such as ask_user) when an interaction provider covers the session. Defaults to false for unattended runs. */
    interactive: z.boolean().optional(),
  }),
  output: z.strictObject({
    sessionId: z.string().min(1),
    agentId: z.string().min(1),
    status: z.enum(["opened", "completed", "failed", "cancelled", "limited"]),
    text: z.string().nullable(),
  }),
});
/** title is optional; when omitted, the creation entry point generates a random display name. */
export const agentCreateSchema = z.strictObject({
  selection: agentSelectionSchema,
  title: z.string().trim().min(1).max(160).optional().describe("Display title for the new Agent. When omitted, a random adjective-and-noun name such as HardStone is generated."),
}).describe("Agent configuration and title.");

export const CreateAgent = defineCreation(Agent, { id: builtin.name("agent.create"), schema: agentCreateSchema });

const inputFields = { submissionId: submissionIdSchema, parts: agentInputPartsSchema };
/** Input from another resource, independent of how the recipient schedules its work. */
export const nonUserAgentInputSchema = z.strictObject({
  ...inputFields,
  sender: agentMessageSenderSchema.and(z.object({ kind: z.enum(["agent", "event"]) })),
});
export type NonUserAgentInput = z.infer<typeof nonUserAgentInputSchema>;

export const SubmitAgentInput = defineAction(Agent, {
  id: builtin.name("agent.submit"),
  schema: z.strictObject({
    ...inputFields, mode: agentInputModeSchema,
    sender: agentMessageSenderSchema.default({ kind: "user" }),
    /** Reject a busy Agent rather than accepting this input into its draft queue. */
    requireIdle: z.boolean().optional(),
    /** Interaction intent when this submission opens a turn; defaults to true (follow host capability). */
    interactive: z.boolean().optional(),
  }),
});
export type SubmitAgentInputData = z.infer<typeof SubmitAgentInput.schema>;
export const ContinueAgent = defineAction(Agent, { id: builtin.name("agent.continue"), schema: z.strictObject({}) });
export const ConfigureAgent = defineAction(Agent, {
  id: builtin.name("agent.configure"), schema: z.strictObject({ selection: agentSelectionSchema }),
});
export const CancelAgent = defineAction(Agent, { id: builtin.name("agent.cancel"), schema: z.strictObject({}) });
