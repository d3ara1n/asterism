import { useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import type { Text } from "@codemirror/state";
import { IslandPanel, useI18n, useRendererCloseGuard } from "@asterism-app/sdk/renderer";
import type { UiText } from "@asterism-app/sdk/contracts";
import { Link2, Save, Search, WrapText } from "lucide-react";
import { useDelayedBusy } from "@asterism-app/ui/async-control";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { Alert, AlertDescription } from "@asterism-app/ui/ui/alert";
import { StatefulButton } from "@asterism-app/ui/ui/stateful-button";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { failureDisplay } from "@asterism-app/ui/error-display";
import { TextEditor, type TextEditorHandle } from "./TextEditor";
import type { TextEditorLineRange, TextEditorNavigation } from "./navigation";
import { editorMessages as messages } from "../messages/editor";

export interface EditorIslandHandle {
  replaceText(text: string | Text, options?: { addToHistory?: boolean }): void;
}

/** The island owns the buffer; its caller supplies persistence and optional source metadata. */
export function EditorIsland({ ref, title, source, actions, banner, filename, text, onSave, onChange, isDirty, saveDisabled = false, gitBase = null, status, format, navigation, onCopyReference }: {
  ref?: Ref<EditorIslandHandle>;
  title: string;
  source?: ReactNode;
  actions?: ReactNode;
  banner?: ReactNode;
  filename: string;
  text: string | Text;
  onSave(text: string): Promise<void>;
  onChange?(content: string): void;
  /** Optional dirty override when the persisted baseline can change outside this editor (e.g., timeline rewind). */
  isDirty?(content: string): boolean;
  saveDisabled?: boolean;
  gitBase?: string | null;
  status?: ReactNode;
  format?: ReactNode;
  navigation?: TextEditorNavigation;
  onCopyReference?(range: TextEditorLineRange): void;
}) {
  const i18n = useI18n();
  const [initial] = useState(text);
  const [content, setContent] = useState(() => initial.toString());
  const [saved, setSaved] = useState(content);
  const [saving, setSaving] = useState(false);
  const [lineWrapping, setLineWrapping] = useState(false);
  const pending = useRef(false);
  const showSaving = useDelayedBusy(saving);
  const [error, setError] = useState<UiText | null>(null);
  const [position, setPosition] = useState({ line: 1, column: 1 });
  const editor = useRef<TextEditorHandle>(null);
  const dirty = isDirty ? isDirty(content) : content !== saved;
  useRendererCloseGuard(() => !pending.current);
  useImperativeHandle(ref, () => ({
    replaceText(next, options) {
      const nextText = typeof next === "string" ? next : next.toString();
      editor.current?.replaceText(next, options);
      setContent(nextText);
      setSaved(nextText);
      setError(null);
    },
  }), []);
  const save = async () => {
    if (pending.current || !dirty || saveDisabled) return;
    pending.current = true;
    setSaving(true); setError(null);
    const submitted = content;
    try {
      await onSave(submitted);
      setSaved(submitted);
    } catch (failure) {
      setError(failureDisplay(failure, messages.saveFailed));
    } finally { pending.current = false; setSaving(false); }
  };
  return <IslandPanel title={title} source={source} dirty={dirty} layout="fill" action={<>
    <IconButton label={i18n.text(messages.find)} onClick={() => editor.current?.find()}><Search /></IconButton>
    <IconButton label={i18n.text(commonMessages.wordWrap)} aria-pressed={lineWrapping}
      variant={lineWrapping ? "selected" : "ghost"} onClick={() => setLineWrapping(value => !value)}><WrapText /></IconButton>
    {onCopyReference && <IconButton label={i18n.text(messages.copyReference)} onClick={() => {
      onCopyReference(editor.current?.selectionRange() ?? { startLine: position.line, endLine: position.line });
    }}><Link2 /></IconButton>}
    <StatefulButton size="sm" busy={saving} showSuccess failed={error !== null || dirty} interrupt={dirty}
      disabled={!dirty || saveDisabled} busyLabel={i18n.text(commonMessages.statusBusy)} onClick={() => void save()}>
      <Save data-icon="inline-start" />{i18n.text(messages.save)}
    </StatefulButton>
    {actions}
  </>}>
    {error && <Alert variant="destructive"><AlertDescription>{i18n.text(error)}</AlertDescription></Alert>}
    {banner}
    <TextEditor ref={editor} filename={filename} initialText={initial} gitBase={gitBase} lineWrapping={lineWrapping} navigation={navigation}
      onChange={next => { setContent(next); onChange?.(next); }} onSave={() => void save()} onPosition={setPosition} onCopyReference={onCopyReference}
      onLanguageError={failure => {
        console.error("Editor language support could not be loaded.", failure);
        setError(messages.languageFailed);
      }} />
    <footer className="type-caption flex shrink-0 items-center justify-between gap-3 border-t px-3 py-1.5 text-muted-foreground">
      <span role="status">{i18n.text(showSaving ? commonMessages.statusBusy : dirty ? messages.unsaved : messages.saved)}
        {status && <> · {status}</>}</span>
      <span>{i18n.formatMessage(messages.position, position)}{format && <> · {format}</>}</span>
    </footer>
  </IslandPanel>;
}
