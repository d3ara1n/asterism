import { useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from "react";
import { AnimatePresence } from "motion/react";
import { Extension, type Editor, type JSONContent, type Range } from "@tiptap/core";
import { useEditor, EditorContent } from "@tiptap/react";
import Document from "@tiptap/extension-document";
import Paragraph from "@tiptap/extension-paragraph";
import Text from "@tiptap/extension-text";
import HardBreak from "@tiptap/extension-hard-break";
import { CharacterCount, Placeholder, UndoRedo } from "@tiptap/extensions";
import { Suggestion, exitSuggestion, findSuggestionMatch } from "@tiptap/suggestion";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { hasReferenceDrag, readReferenceDrag } from "@asterism-app/sdk/renderer";
import { ReferenceChip } from "./reference-node";
import { parseComposerInline, parseComposerText, parsePastedReferences, referenceNodeName, serializeDoc } from "./reference-serialization";
import { referenceTriggerAllowedAfter } from "../../shared/reference-trigger";
import type { SuggestionMenuHandle } from "../../shared/suggestion-menu";
import { ReferenceMenu } from "./reference-menu";
import { composerTextLimit } from "./draft";
import { ComposerWritingMotion, predictionInk, referenceInk, writingMotionKey } from "./writing-motion";
import styles from "./composer.module.css";

export interface ComposerEditorHandle {
  focus(): void;
  editPrediction(): void;
  appendText(text: string): "tooLong" | void;
}

const suggestionKey = new PluginKey("referenceSuggestion");

/** Live callbacks, labels and menu state read by the editor's extensions, which are created once per editor. */
interface EditorBridge {
  placeholder: string;
  prediction: string | null;
  label: string;
  submit(): void;
  saveDraft(): void;
  change(text: string): void;
  suggestion(value: { query: string; range: Range } | null): void;
  menu: SuggestionMenuHandle | null;
  inResource: boolean;
  /** Listbox id while the menu is open, and its active option for aria-activedescendant. */
  listId: string | null;
  activeId: string | null;
}

/** `@` opens the reference menu; the plugin owns trigger matching, dismissal and IME composition state. */
function referenceSuggestion(bridge: { current: EditorBridge }) {
  return Extension.create({
    name: "referenceSuggestion",
    // Runs before the submit keymap so Enter activates a menu row while the menu is open.
    priority: 1000,
    addProseMirrorPlugins() {
      return [Suggestion({
        editor: this.editor,
        pluginKey: suggestionKey,
        char: "@",
        allowedPrefixes: null,
        findSuggestionMatch: config => {
          const match = findSuggestionMatch({ ...config, allowSpaces: bridge.current.inResource });
          if (!match) return null;
          const doc = config.$position.doc;
          const previous = match.range.from > 0 ? doc.textBetween(match.range.from - 1, match.range.from, "\n", "\uFFFC") : "";
          return referenceTriggerAllowedAfter(previous) ? match : null;
        },
        allow: ({ editor }) => editor.isEditable,
        render: () => ({
          onStart: ({ query, range }) => bridge.current.suggestion({ query, range }),
          onUpdate: ({ query, range }) => bridge.current.suggestion({ query, range }),
          onExit: () => { bridge.current.inResource = false; bridge.current.suggestion(null); },
          onKeyDown: ({ event }) => bridge.current.menu?.keyDown(event) ?? false,
        }),
      })];
    },
  });
}

function editPrediction(editor: Editor, prediction: string | null) {
  if (!prediction || !editor.isEditable || !editor.isEmpty || editor.view.composing) return false;
  return editor.chain().insertContent({ type: "text", text: prediction })
    .setMeta(writingMotionKey, predictionInk(editor.state.selection.from, prediction)).focus("end").run();
}

/** Ctrl+Enter takes precedence over HardBreak's Mod+Enter on Windows and Linux. */
function composerShortcuts(bridge: { current: EditorBridge }) {
  return Extension.create({
    name: "composerShortcuts",
    priority: 900,
    addKeyboardShortcuts() {
      return {
        Enter: () => { bridge.current.submit(); return true; },
        Tab: ({ editor }) => editPrediction(editor, bridge.current.prediction),
        "Ctrl-Enter": () => { bridge.current.saveDraft(); return true; },
      };
    },
  });
}

/** Dropped or pasted reference links are parsed into inline chips. */
const referenceDrop = Extension.create({
  name: "referenceDrop",
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [new Plugin({
      props: {
        handleDOMEvents: {
          dragover: (_view, event) => {
            if (!event.dataTransfer || !hasReferenceDrag(event.dataTransfer)) return false;
            event.preventDefault();
            event.dataTransfer.dropEffect = editor.isEditable ? "copy" : "none";
            return true;
          },
        },
        handleDrop: (view, event) => {
          const text = event.dataTransfer && readReferenceDrag(event.dataTransfer);
          if (text == null) return false;
          event.preventDefault();
          if (!editor.isEditable || !text) return true;
          const position = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ?? view.state.selection.to;
          editor.chain().focus().insertContentAt(position, [...parseComposerInline(text), { type: "text", text: " " }]).run();
          return true;
        },
        handlePaste: (_view, event) => {
          if (!editor.isEditable || !event.clipboardData || event.clipboardData.files.length > 0) return false;
          const text = event.clipboardData.getData("text/plain");
          const nodes = text ? parsePastedReferences(text) : null;
          if (!nodes) return false;
          event.preventDefault();
          editor.chain().focus().insertContent(nodes).run();
          return true;
        },
      },
    })];
  },
});

function createOptions(bridge: { current: EditorBridge }) {
  return {
    extensions: [
      Document, Paragraph, Text, HardBreak, UndoRedo, ReferenceChip,
      CharacterCount.configure({ limit: composerTextLimit }),
      Placeholder.configure({ placeholder: () => bridge.current.prediction ?? bridge.current.placeholder }),
      referenceSuggestion(bridge), composerShortcuts(bridge), referenceDrop, ComposerWritingMotion,
    ],
    editorProps: {
      attributes: () => {
        const { label, listId, activeId, prediction } = bridge.current;
        return {
          "data-slot": "input-group-control",
          "aria-label": label,
          ...prediction ? { "aria-placeholder": prediction, "aria-keyshortcuts": "Tab" } : {},
          "aria-multiline": "true",
          "aria-haspopup": "listbox",
          "aria-expanded": listId ? "true" : "false",
          // ProseMirror stringifies attribute values, so absent relations are omitted rather than undefined.
          ...listId ? { "aria-controls": listId } : {},
          ...activeId ? { "aria-activedescendant": activeId } : {},
          class: styles.editorSurface,
        };
      },
    },
    onUpdate: ({ editor }: { editor: Editor }) => bridge.current.change(serializeDoc(editor.getJSON())),
    onBlur: ({ editor }: { editor: Editor }) => exitSuggestion(editor.view, suggestionKey),
  };
}

/**
 * Composer text field with inline reference chips. The draft text is the source of truth: edits are serialized into it,
 * and external changes (restore, send, discard) replace the document when they differ from the current serialization.
 */
export function ComposerEditor({ ref, value, placeholder, prediction, label, disabled, onChange, onSubmit, onSaveDraft }: {
  ref: Ref<ComposerEditorHandle>; value: string; placeholder: string; prediction: string | null; label: string; disabled: boolean;
  onChange(text: string): void; onSubmit(): void; onSaveDraft(): void;
}) {
  const [suggestion, setSuggestion] = useState<{ query: string; range: Range } | null>(null);
  const [composing, setComposing] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const listId = useId();
  const bridge = useRef<EditorBridge>(null!);
  bridge.current ??= { placeholder, prediction, label, submit: onSubmit, saveDraft: onSaveDraft, change: onChange, suggestion: setSuggestion, menu: null, inResource: false, listId: null, activeId: null };
  Object.assign(bridge.current, { placeholder, prediction, label, submit: onSubmit, saveDraft: onSaveDraft, change: onChange,
    listId: suggestion ? listId : null, activeId: suggestion ? activeId : null });
  // Options stay referentially stable so the React binding never resets the editor's view props.
  const [options] = useState(() => createOptions(bridge));
  const editor = useEditor(options, []);

  useImperativeHandle(ref, () => ({
    focus: () => { editor.commands.focus(null, { scrollIntoView: false }); },
    editPrediction: () => { editPrediction(editor, bridge.current.prediction); },
    appendText(text) {
      if (disabled || !editor.isEditable || !text) return;
      const current = serializeDoc(editor.getJSON());
      const suffix = current && !current.endsWith("\n") ? `\n${text}` : text;
      if (current.length + suffix.length > composerTextLimit) return "tooLong";
      // Use literal nodes so path punctuation cannot become markup or a reference chip.
      const content = suffix.split("\n").flatMap<JSONContent>((line, index) => [
        ...index ? [{ type: "hardBreak" }] : [],
        ...line ? [{ type: "text", text: line }] : [],
      ]);
      editor.chain().insertContentAt(editor.state.doc.content.size - 1, content).focus("end").run();
    },
  }), [editor, disabled]);

  useEffect(() => {
    if (serializeDoc(editor.getJSON()) === value) return;
    editor.chain().setMeta("addToHistory", false).setContent(parseComposerText(value), { emitUpdate: false }).run();
  }, [editor, value]);

  useEffect(() => { editor.setEditable(!disabled, false); }, [editor, disabled]);

  // Placeholder, label and menu ARIA state are read from the bridge during decoration and attribute updates;
  // an empty transaction refreshes them.
  const open = suggestion !== null;
  useLayoutEffect(() => { editor.view.dispatch(editor.state.tr.setMeta("addToHistory", false)); },
    [editor, placeholder, prediction, label, open, activeId]);

  return <div className={styles.editorWrap} onCompositionStartCapture={() => setComposing(true)}
    onCompositionEndCapture={() => setComposing(false)} onBlur={() => setComposing(false)}>
    <EditorContent className={styles.editorViewport} editor={editor} />
    <AnimatePresence>
      {suggestion && <ReferenceMenu key="references" ref={menu => { bridge.current.menu = menu; }} listId={listId} query={suggestion.query} composing={composing}
        onActiveChange={setActiveId}
        onNavigate={scope => {
          bridge.current.inResource = scope;
          // The old query addressed a different scope. Keep the trigger, but clear its text.
          const { from, to } = suggestion.range;
          if (to > from + 1) editor.chain().focus().deleteRange({ from: from + 1, to }).run();
        }}
        onSelect={(label, href) => {
          editor.chain().focus()
            .insertContentAt(suggestion.range, [
              { type: referenceNodeName, attrs: { label, href } }, { type: "text", text: " " }])
            .setMeta(writingMotionKey, referenceInk(suggestion.range.from))
            .run();
        }} />}
    </AnimatePresence>
  </div>;
}
