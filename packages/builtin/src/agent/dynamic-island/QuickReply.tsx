import { SubmitAgentInput } from "@asterism-app/builtin-api/contracts";
import { useI18n, useRendererConfig, useRendererObject, type RendererObjectContext } from "@asterism-app/sdk/renderer";
import { IslandComposer } from "@asterism-app/sdk/ui";
import { useState, useSyncExternalStore } from "react";
import { commonMessages } from "../../messages/common";
import { conversationMessages } from "../../messages/conversation";
import { BuiltinSettings } from "../../settings/contract";
import type { AgentDraft } from "../drafts-contract";
import { ConversationInput } from "../conversation/conversation-input";
import { composerTextLimit } from "../conversation/draft";
import { islandMessages as messages } from "./messages";
import styles from "./island.module.css";

function createQuickReply(input: RendererObjectContext["input"]) {
  return new ConversationInput(() => input(SubmitAgentInput));
}
const closeQuickReply = (reply: ConversationInput) => reply.close();

/** The quick editor and submission identity outlive the composer, including while a tool owns the action area. */
export function QuickReply({ running, drafts }: { running: boolean; drafts: readonly AgentDraft[] }) {
  const i18n = useI18n();
  const object = useRendererObject();
  const { runningSendMode } = useRendererConfig(BuiltinSettings);
  const reply = object.retained.get("asterism.builtin/agent.island-reply", () => createQuickReply(object.input), closeQuickReply);
  const { draft, submission } = reply;
  const { text, locked } = useSyncExternalStore(draft.subscribe, draft.getSnapshot);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const queued = drafts.some(item => item.id === sent && item.mode !== "none");
  const mode = running ? runningSendMode : "send";
  const tooLong = text.length > composerTextLimit;
  const send = async () => {
    if (!object.view.ready || tooLong || !text.trim()) return;
    setError(null);
    try {
      await reply.mutate(async () => {
        const input = { mode: runningSendMode, parts: draft.parts(false) };
        const submissionId = submission.forInput(input);
        const result = await object.invoke(SubmitAgentInput, { ...input, submissionId });
        if (!result.ok) {
          setError(i18n.text(result.error.display ?? result.error.message));
          return false;
        }
        setSent(submissionId);
        reply.accepted();
        return true;
      });
    } catch {
      setError(i18n.text(messages.sendFailed));
    }
  };
  const problem = tooLong ? i18n.formatMessage(conversationMessages.inputTooLong, { limit: composerTextLimit }) : error;
  return <>
    {problem && <div role="alert" className={styles.error}>{problem}</div>}
    <span role="status" className={styles.receipt}>{locked ? i18n.text(messages.sending) : queued ? i18n.text(messages.queued) : null}</span>
    <IslandComposer value={text} onChange={value => { setError(null); draft.setText(value); }} onSend={send}
      disabled={!object.view.ready} sending={locked} invalid={tooLong} queued={queued} mode={mode}
      placeholder={i18n.text(mode === "send" ? conversationMessages.messagePlaceholder : messages[mode])}
      sendLabel={i18n.text(mode === "send" ? commonMessages.sendMessage
        : mode === "steer" ? conversationMessages.draftSteerHint : conversationMessages.draftFollowHint)} />
  </>;
}
