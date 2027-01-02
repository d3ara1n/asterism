import { useI18n, useRendererConfig, type RendererResourceContext, type RendererReceipt } from "@asterism-app/sdk/renderer";
import { SubmitAgentInput, ConfigureAgent, ContinueAgent, CancelAgent, type AgentInputPart, type AgentSelection } from "@asterism-app/builtin-api/contracts";
import { createContext, useContext, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { composerContent, composerTextLimit } from "./draft";
import type { InputPrediction } from "../data";
import type { AgentExecutionState } from "../state";
import { DiscardAgentDraft, ExchangeAgentDraft, MoveAgentDraft, SaveAgentDraft, SetAgentDraftMode, type AgentDraft, type DraftMode } from "../drafts-contract";
import { conversationMessages } from "../../messages/conversation";
import { BuiltinSettings } from "../../settings/contract";
import { ConversationInput } from "./conversation-input";

const Interaction = createContext<ReturnType<typeof useAgentConversation> | null>(null);
export const AgentConversationProvider = Interaction.Provider;
export function useConversationInteraction() {
  const interaction = useContext(Interaction);
  if (!interaction) throw new Error("Agent conversation interaction requires its card.");
  return interaction;
}

/** The editor, submission identity and any unconfirmed exchange survive card remounts. */
const interactionKey = "asterism.builtin/agent.interaction";

/** Keep only the identity-bound input capability, not the view context and its captured session observation. */
function createInteraction(input: RendererResourceContext["input"]) {
  return new ConversationInput(() => input(SubmitAgentInput));
}
// Retention also owns the disposer; defining it here avoids retaining the hook's shared closure context.
const closeInteraction = (input: ConversationInput) => input.close();
export function useAgentConversation(object: RendererResourceContext, hasSelection: boolean, executionState: AgentExecutionState,
  drafts: readonly AgentDraft[], offer: InputPrediction) {
  const i18n = useI18n();
  const { runningSendMode, inputPrediction } = useRendererConfig(BuiltinSettings);
  const prediction = inputPrediction ? offer : null;
  const current = object.retained.get(interactionKey,
    () => createInteraction(object.input),
    closeInteraction);
  const { draft, submission } = current;
  const phase = useSyncExternalStore(current.subscribe, current.getSnapshot);
  const accepted = (result: RendererReceipt) => {
    if (!result.ok) toast.error(i18n.text(result.error.display ?? result.error.message));
    return result.ok;
  };
  const { ready } = object.view;
  const editable = ready && phase === "idle";
  const writable = editable && hasSelection;
  const mutate = async (work: () => Promise<boolean>) => {
    if (!editable) return false;
    try { return await current.mutate(work); }
    catch { toast.error(i18n.text(conversationMessages.draftTransferFailed)); return false; }
  };
  const send = async (): Promise<boolean> => {
    const { pending: parts } = composerContent(draft.getSnapshot(), prediction);
    if (!writable || !parts) return false;
    return mutate(async () => {
      // Admission decides whether to queue the message. Idle submissions ignore the mode.
      const input = { mode: runningSendMode, parts };
      const result = await object.invoke(SubmitAgentInput, {
        ...input, submissionId: submission.forInput({ contract: SubmitAgentInput.id, input }),
      }, { content: draft.content() });
      if (!accepted(result)) return false;
      current.accepted("", offer?.replyId);
      return true;
    });
  };
  /** Preserve the complete current input in the draft box with mode none before replacing it. */
  const saveCurrent = () => current.saveCurrent(() => object.input(SaveAgentDraft), async ({ parts, content }) => {
    const input = { parts };
    return accepted(await object.invoke(SaveAgentDraft, {
      ...input, submissionId: submission.forInput({ contract: SaveAgentDraft.id, input }),
    }, { content }));
  });
  const replaceInput = (text: string): Promise<boolean> => mutate(async () => {
    if (text.length > composerTextLimit) {
      toast.error(i18n.formatMessage(conversationMessages.inputTooLong, { limit: composerTextLimit }));
      return false;
    }
    if (!await saveCurrent()) return false;
    current.accepted(text);
    return true;
  });
  return {
    draft, drafts, prediction, writable, editable, executionState, configurable: ready,
    // Only an exchange whose receipt was unknown needs the user; an exchange still in its first attempt is ordinary work.
    pendingTake: phase === "unconfirmed" || phase === "retrying",
    canRetryTake: ready && phase === "unconfirmed",
    async retryTake(): Promise<boolean> {
      if (!ready) return false;
      try {
        const result = await current.retryExchange((input, content) => object.invoke(ExchangeAgentDraft, input, { content }));
        return result ? accepted(result) : false;
      } catch { toast.error(i18n.text(conversationMessages.draftExchangePending)); return false; }
    },
    async configure(selection: AgentSelection) { return accepted(await object.invoke(ConfigureAgent, { selection })); },
    send,
    save: (): Promise<boolean> => replaceInput(""),
    insertSavedText: replaceInput,
    async reedit(parts: readonly AgentInputPart[], rewind: () => Promise<boolean>) {
      try { return await current.reedit(parts, object.content, rewind, saveCurrent); }
      catch { toast.error(i18n.text(conversationMessages.draftTransferFailed)); return false; }
    },
    async setMode(item: AgentDraft, mode: DraftMode) {
      if (!editable || mode === item.mode) return false;
      try { return accepted(await object.invoke(SetAgentDraftMode, { id: item.id, mode })); }
      catch { toast.error(i18n.text(conversationMessages.modeUpdateFailed)); return false; }
    },
    async discard(item: AgentDraft): Promise<boolean> {
      if (!editable) return false;
      try { return accepted(await object.invoke(DiscardAgentDraft, { id: item.id })); }
      catch { toast.error(i18n.text(conversationMessages.draftTransferFailed)); return false; }
    },
    async move(item: AgentDraft, before: string | null): Promise<boolean> {
      if (!editable) return false;
      try { return accepted(await object.invoke(MoveAgentDraft, { id: item.id, before })); }
      catch { toast.error(i18n.text(conversationMessages.draftTransferFailed)); return false; }
    },
    async take(item: AgentDraft): Promise<boolean> {
      return mutate(async () => accepted(await current.exchange(item, object.content,
        () => object.input(ExchangeAgentDraft),
        (input, content) => object.invoke(ExchangeAgentDraft, input, { content }))));
    },
    async resume() { if (writable && executionState === "incomplete") accepted(await object.invoke(ContinueAgent, {})); },
    cancel: async () => accepted(await object.invoke(CancelAgent, {})),
  };
}
