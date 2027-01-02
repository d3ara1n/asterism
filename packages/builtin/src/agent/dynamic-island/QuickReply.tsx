import { SubmitAgentInput } from "@asterism-app/builtin-api/contracts";
import type { UiText } from "@asterism-app/sdk/contracts";
import { useI18n, useRendererConfig, useRendererResource, type RendererResourceContext } from "@asterism-app/sdk/renderer";
import { failureDisplay, IslandComposer } from "@asterism-app/sdk/ui";
import { useSyncExternalStore } from "react";
import { commonMessages } from "../../messages/common";
import { conversationMessages } from "../../messages/conversation";
import { BuiltinSettings } from "../../settings/contract";
import type { AgentDraft } from "../drafts-contract";
import { ConversationInput } from "../conversation/conversation-input";
import { composerTextLimit } from "../conversation/draft";
import { islandMessages as messages } from "./messages";
import styles from "./island.module.css";

function createQuickReply(input: RendererResourceContext["input"]) {
  return {
    editor: new ConversationInput(() => input(SubmitAgentInput)),
    error: null as UiText | null,
    sent: null as string | null,
  };
}
const closeQuickReply = (reply: ReturnType<typeof createQuickReply>) => reply.editor.close();

/** Keep feedback with the editor while a tool owns the action area. Draft edits and lock changes publish both. */
export function QuickReply({ running, drafts }: { running: boolean; drafts: readonly AgentDraft[] }) {
  const i18n = useI18n();
  const object = useRendererResource();
  const { runningSendMode } = useRendererConfig(BuiltinSettings);
  const reply = object.retained.get("asterism.builtin/agent.island-reply", () => createQuickReply(object.input), closeQuickReply);
  const { draft, submission } = reply.editor;
  const { text, locked } = useSyncExternalStore(draft.subscribe, draft.getSnapshot);
  const queued = drafts.some(item => item.id === reply.sent && item.mode !== "none");
  const mode = running ? runningSendMode : "send";
  const tooLong = text.length > composerTextLimit;
  const send = async () => {
    if (!object.view.ready || tooLong || !text.trim()) return;
    reply.error = null;
    await reply.editor.mutate(async () => {
      try {
        const input = { mode: runningSendMode, parts: draft.parts(false) };
        const submissionId = submission.forInput(input);
        const result = await object.invoke(SubmitAgentInput, { ...input, submissionId });
        if (!result.ok) {
          reply.error = result.error.display ?? result.error.message;
          return false;
        }
        reply.sent = submissionId;
        reply.editor.accepted();
        return true;
      } catch (failure) {
        reply.error = failureDisplay(failure, messages.sendFailed);
        return false;
      }
    });
  };
  const problem = tooLong ? i18n.formatMessage(conversationMessages.inputTooLong, { limit: composerTextLimit })
    : reply.error && i18n.text(reply.error);
  return <>
    {problem && <div role="alert" className={styles.error}>{problem}</div>}
    <span role="status" className={styles.receipt}>{locked ? i18n.text(messages.sending) : queued ? i18n.text(messages.queued) : null}</span>
    <IslandComposer value={text} onChange={value => { reply.error = null; draft.setText(value); }} onSend={send}
      disabled={!object.view.ready} sending={locked} invalid={tooLong} queued={queued} mode={mode}
      placeholder={i18n.text(mode === "send" ? conversationMessages.messagePlaceholder : messages[mode])}
      sendLabel={i18n.text(mode === "send" ? commonMessages.sendMessage
        : mode === "steer" ? conversationMessages.draftSteerHint : conversationMessages.draftFollowHint)} />
  </>;
}
