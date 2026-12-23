import { nanoid } from "nanoid";
import { Agent, Reactor, SubmitAgentInput, SubmitReactorInput, type NonUserAgentInput } from "@asterism-app/builtin-api/contracts";
import type { ResourceRef, ResourceSnapshot } from "@asterism-app/sdk/contracts";
import { PluginApiError, type ResourceActionOptions, type SessionExecutor } from "@asterism-app/sdk/runtime";

/** Recipient selection stays with the sender, using its own links or the bound send target. */
export function isInputRecipient({ ref }: ResourceSnapshot): boolean {
  return ref.kind === Agent.kind || ref.kind === Reactor.kind;
}

export function deliverInput(
  session: SessionExecutor, recipient: ResourceRef, { parts, sender }: Omit<NonUserAgentInput, "submissionId">,
  { interactive, ...options }: ResourceActionOptions & { interactive?: boolean },
): Promise<void> {
  const input = { submissionId: nanoid(16), parts, sender };
  if (recipient.kind === Reactor.kind) return session.invoke(SubmitReactorInput, recipient, input, options);
  if (recipient.kind === Agent.kind) return session.invoke(SubmitAgentInput, recipient, {
    ...input, mode: "steer", ...(interactive !== undefined && { interactive }),
  }, options);
  throw new PluginApiError("invalid_argument", "The recipient is not an Agent or Reactor.");
}
