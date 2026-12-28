import { AgentSelection, AgentDrafts } from "./data.ts";
import { PluginApiError, type LanguageModelServices, type ObjectReader, type ObjectExecutor, type ObjectInitializer, type ObjectWriter, type ContentReader } from "@asterism-app/sdk/runtime";
import { type SubmitAgentInputData, AgentInputMessage, AgentInputAccepted, type AgentConfiguration } from "@asterism-app/builtin-api/contracts";
import { selectionOf, type AgentSelectionService } from "./selection.ts";
import { nativeCheckpoint } from "./context-projection.ts";
import { projectAgentContext } from "./projection.ts";
import { formatModelExpression, type SystemPrompt } from "@asterism-app/sdk/contracts";
import type { WorkMessages } from "./work-projection.ts";
import { duplicateSubmission, rememberSubmission } from "./submissions.ts";
import { projectInputMessage } from "./input-message.ts";

function writeInput(input: SubmitAgentInputData, object: ObjectReader, writer: ObjectWriter, queued: boolean) {
  if (queued) writer.set(AgentDrafts, [...object.get(AgentDrafts) ?? [], {
    id: input.submissionId, mode: input.mode, parts: input.parts, sender: input.sender,
  }]);
  else writer.append(AgentInputMessage, { parts: input.parts, startsTurn: true, sender: input.sender });
  rememberSubmission(object, writer, input);
}

/** Resource actions accept inputs independently and share model preflight checks; submission identity and persistence form one atomic acceptance. */
export function createAdmission(deps: { selection: AgentSelectionService; models: LanguageModelServices; running(object: ObjectReader): boolean; projectMessages: WorkMessages; systemPrompt: (agent: Pick<AgentConfiguration, "id" | "systemPrompt">, resourceId: string) => SystemPrompt }) {
  const checkBusy = (object: ObjectReader, requireIdle: boolean) => {
    const running = deps.running(object);
    if (running && requireIdle) throw new PluginApiError("conflict", "This agent is running. Cancel or wait for it to finish.");
    return running;
  };
  const ready = (object: ObjectReader) => {
    if (!object.snapshot()) throw new PluginApiError("not_found", "The agent is not on the continuation path.");
    selectionOf(object);
  };
  const validate = async (object: ObjectReader, signal: AbortSignal, content: ContentReader, input?: SubmitAgentInputData) => {
    const current = object.get(AgentSelection);
    if (!current) return;
    const agent = deps.selection.agent(current.selection), snapshot = object.session.snapshot();
    const target = deps.selection.target(current.selection);
    const info = deps.models.list().find(entry => entry.model === formatModelExpression(target));
    const context = projectAgentContext(snapshot, object.ref.id, info);
    const messages = deps.projectMessages(snapshot, object.ref.id, context, !!input);
    if (input) messages.push(projectInputMessage(input));
    await deps.models.validate({ target, checkpoint: nativeCheckpoint(context), system: deps.systemPrompt(agent, object.ref.id), messages, signal }, { content });
  };
  return {
    acceptInitial(input: SubmitAgentInputData, object: ObjectInitializer) {
      object.commit(writer => { writeInput(input, object, writer, false); });
    },
    async prepareSubmit(input: SubmitAgentInputData, object: ObjectReader, signal: AbortSignal, content: ContentReader): Promise<void> {
      if (duplicateSubmission(object, input)) return;
      // Inputs received during execution are accepted into the draft box only; the model target and full context are revalidated at the actual request boundary.
      if (checkBusy(object, input.requireIdle === true)) return;
      await validate(object, signal, content, input);
    },
    submit(input: SubmitAgentInputData, object: ObjectExecutor): boolean {
      if (duplicateSubmission(object, input)) return false;
      const queued = checkBusy(object, input.requireIdle === true);
      object.commit(writer => {
        ready(object);
        writeInput(input, object, writer, queued);
      });
      object.events.publish(AgentInputAccepted, { input, queued });
      return !queued;
    },
    async prepareResume(object: ObjectReader, signal: AbortSignal, content: ContentReader): Promise<void> {
      checkBusy(object, true);
      await validate(object, signal, content);
    },
    resume(object: ObjectReader): void {
      checkBusy(object, true);
      ready(object);
    },
  };
}
