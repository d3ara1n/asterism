import { useId, useImperativeHandle, useRef, useState, type Ref } from "react";
import { AtSign, Send } from "lucide-react";
import { AnimatePresence } from "motion/react";
import { agentUrl, referenceMarkdown } from "@asterism-app/sdk/contracts";
import { useI18n } from "@asterism-app/sdk/renderer";
import { IconButton, StatefulIconButton, Textarea, commonMessages } from "@asterism-app/sdk/ui";
import { roomMessages as messages } from "../messages/room";
import { referenceAtCaret } from "../shared/reference-trigger";
import { SuggestionMenu, type SuggestionMenuHandle } from "../shared/suggestion-menu";
import type { RoomViewMember } from "./contract";
import styles from "./room.module.css";

export interface RoomComposerHandle {
  focus(): void;
  insertMention(member: RoomViewMember): void;
}

export function RoomComposerRow({ ref, members, text, sending, onChange, onSend }: {
  ref: Ref<RoomComposerHandle>;
  members: readonly RoomViewMember[];
  text: string;
  sending: boolean;
  onChange(text: string): void;
  onSend(): void;
}) {
  const i18n = useI18n();
  const input = useRef<HTMLTextAreaElement>(null);
  const menu = useRef<SuggestionMenuHandle>(null);
  const listId = useId();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);
  const [match, setMatch] = useState<ReturnType<typeof referenceAtCaret>>(null);
  const dismissed = useRef<number | null>(null);
  const suggestion = members.length > 0 && !sending ? match : null;
  const needle = suggestion?.query.toLowerCase();
  const rows = needle ? members.filter(member => member.title.toLowerCase().includes(needle)) : members;

  const updateMatch = (element: HTMLTextAreaElement) => {
    const next = referenceAtCaret(element.value, element.selectionStart, element.selectionEnd, match?.from);
    // Escape dismisses the current trigger, including subsequent edits to its query.
    if (next && next.from === dismissed.current) return;
    dismissed.current = null;
    setMatch(next);
  };

  const openMenu = () => {
    const element = input.current!;
    element.focus();
    dismissed.current = null;
    const { selectionStart: start, selectionEnd: end } = element;
    const existing = referenceAtCaret(element.value, start, end, match?.from);
    if (existing) { setMatch(existing); return; }
    element.setRangeText("@", start, end, "end");
    onChange(element.value);
    setMatch({ from: start, to: start + 1, query: "" });
  };

  const insertMention = (member: RoomViewMember) => {
    const element = input.current!;
    const { selectionStart: start, selectionEnd: end } = element;
    const range = referenceAtCaret(element.value, start, end, match?.from);
    const token = `${referenceMarkdown(member.title, agentUrl(member.title))} `;
    element.setRangeText(token, range?.from ?? start, range?.to ?? end, "end");
    onChange(element.value);
    dismissed.current = null;
    setMatch(null);
    element.focus();
  };
  useImperativeHandle(ref, () => ({ focus: () => input.current?.focus(), insertMention }));

  return <div className={styles.composerRow}>
    {members.length > 0 && <IconButton type="button" size="icon" variant="ghost" label={i18n.text(messages.mentionMember)}
      disabled={sending} onMouseDown={event => event.preventDefault()} onClick={openMenu}>
      <AtSign />
    </IconButton>}
    <Textarea ref={input} rows={1} value={text} readOnly={sending} aria-label={i18n.text(messages.composerLabel)}
      placeholder={i18n.text(messages.composerHint)} className={styles.composerInput}
      aria-autocomplete="list" aria-haspopup="listbox" aria-expanded={!!suggestion}
      aria-controls={suggestion ? listId : undefined} aria-activedescendant={suggestion ? activeId ?? undefined : undefined}
      onCompositionStart={() => setComposing(true)} onCompositionEnd={() => setComposing(false)}
      onBlur={() => { setComposing(false); setMatch(null); }}
      onSelect={event => updateMatch(event.currentTarget)}
      onChange={event => { onChange(event.currentTarget.value); updateMatch(event.currentTarget); }}
      onKeyDown={event => {
        if (composing || event.nativeEvent.isComposing || sending) return;
        if (suggestion && event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          dismissed.current = suggestion.from;
          setMatch(null);
          return;
        }
        if (suggestion && menu.current?.keyDown(event.nativeEvent)) {
          event.preventDefault();
          return;
        }
        if (event.key !== "Enter" || event.shiftKey) return;
        event.preventDefault();
        dismissed.current = null;
        setMatch(null);
        onSend();
      }} />
    <StatefulIconButton type="submit" variant="default" size="icon" label={i18n.text(messages.send)}
      busy={sending} disabled={!text.trim()}>
      <Send />
    </StatefulIconButton>
    <AnimatePresence>
      {suggestion && <SuggestionMenu key="members" ref={menu} listId={listId} label={i18n.text(messages.members)}
        query={suggestion.query} composing={composing} rows={rows} hint={i18n.text(commonMessages.noMatches)}
        onActiveChange={setActiveId} onSelect={insertMention}
        presentRow={member => ({
          key: member.resourceId, label: member.title, detail: member.type,
          icon: <AtSign size={16} className={styles.mentionIcon} aria-hidden />,
        })} />}
    </AnimatePresence>
  </div>;
}
