import { defineAction, defineCreation } from "@asterism-app/sdk/contracts";
import { z } from "zod";
import { nonUserAgentInputSchema } from "./agent.ts";
import { agentSelectionSchema } from "./configuration.ts";
import { builtin } from "./identity.ts";

export const Reactor = builtin.resource("reactor", z.object({}));

const concurrency = z.number().int().positive().describe("Maximum number of concurrent runs.");
export const reactorCreateSchema = z.strictObject({
  selection: agentSelectionSchema,
  title: z.string().trim().min(1).max(160).optional().describe("Display title for the new Reactor."),
  concurrency: concurrency.default(4),
});
export const CreateReactor = defineCreation(Reactor, { id: builtin.name("reactor.create"), schema: reactorCreateSchema });
export const SubmitReactorInput = defineAction(Reactor, {
  id: builtin.name("reactor.submit"), schema: nonUserAgentInputSchema,
});
export type SubmitReactorInputData = z.infer<typeof SubmitReactorInput.schema>;
export const ConfigureReactor = defineAction(Reactor, {
  id: builtin.name("reactor.configure"), schema: z.strictObject({ selection: agentSelectionSchema, concurrency }),
});
export const CancelRun = defineAction(Reactor, {
  id: builtin.name("reactor.cancel-run"), schema: z.strictObject({ runId: z.string().min(1) }),
});
