import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "@asterism-app/sdk/renderer";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@asterism-app/ui/ui/context-menu";
import { Clipboard, Copy, Link2, Scissors } from "lucide-react";
import { toast } from "sonner";
import { Compartment, EditorState, Prec, Transaction, type Text } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { indentWithTab } from "@codemirror/commands";
import { LanguageDescription, syntaxHighlighting } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { getSearchQuery, openSearchPanel, search, type SearchQuery } from "@codemirror/search";
import { chinesePhrases } from "./phrases.ts";
import { editorTheme } from "./theme.ts";
import { loadEditorHighlightStyle } from "./highlight.ts";
import { SearchPanel } from "./SearchPanel";
import { gitGutter, setGitBaseline } from "./git-gutter";
import { createHintPortals, type HintPortal } from "./hint-portals";
import { HintPortals } from "./HintPortals";
import { editorSetup } from "./setup";
import { formatLineRangeFragment, resolveLineSelection, selectionLineRange, type TextEditorLineRange, type TextEditorNavigation } from "./navigation";
import { editorMessages as messages } from "../messages/editor";

export interface TextEditorHandle {
  find(): void;
  selectionRange(): TextEditorLineRange | null;
  replaceText(text: string | Text, options?: { addToHistory?: boolean }): void;
}

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff;
const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff;

function minimalChange(current: string, next: string): { from: number; to: number; insert: string } {
  const min = Math.min(current.length, next.length);
  let prefix = 0;
  while (prefix < min && current.charCodeAt(prefix) === next.charCodeAt(prefix)) prefix++;
  if (prefix > 0 && isHighSurrogate(current.charCodeAt(prefix - 1))
    && ((prefix < current.length && isLowSurrogate(current.charCodeAt(prefix)))
      || (prefix < next.length && isLowSurrogate(next.charCodeAt(prefix))))) {
    prefix--;
  }
  const maxSuffix = min - prefix;
  let suffix = 0;
  while (suffix < maxSuffix && current.charCodeAt(current.length - 1 - suffix) === next.charCodeAt(next.length - 1 - suffix)) suffix++;
  if (suffix > 0 && isLowSurrogate(current.charCodeAt(current.length - suffix))
    && ((current.length - suffix > 0 && isHighSurrogate(current.charCodeAt(current.length - suffix - 1)))
      || (next.length - suffix > 0 && isHighSurrogate(next.charCodeAt(next.length - suffix - 1))))) {
    suffix--;
  }
  return { from: prefix, to: current.length - suffix, insert: next.slice(prefix, next.length - suffix) };
}

function insidePanel(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(".cm-panels") !== null;
}

/** A text editing surface independent of files, resource identity, and island placement. */
export function TextEditor({ ref, filename, initialText, readOnly = false, lineWrapping = false, gitBase = null, navigation, onChange, onSave, onPosition, onLanguageError, onCopyReference }: {
  ref?: Ref<TextEditorHandle>;
  filename: string;
  initialText: string | Text;
  readOnly?: boolean;
  lineWrapping?: boolean;
  gitBase?: string | null;
  navigation?: TextEditorNavigation;
  onChange?(text: string): void;
  onSave?(): void;
  onPosition(position: { line: number; column: number }): void;
  onLanguageError(error: unknown): void;
  onCopyReference?(range: TextEditorLineRange): void;
}) {
  const i18n = useI18n();
  const container = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView | null>(null);
  const settings = useRef(new Compartment()).current;
  const [panel, setPanel] = useState<{ dom: HTMLElement; view: EditorView; query: SearchQuery } | null>(null);
  const [hints, setHints] = useState<HintPortal[]>([]);
  const [menuState, setMenuState] = useState<{ hasSelection: boolean; range: TextEditorLineRange }>({
    hasSelection: false, range: { startLine: 1, endLine: 1 },
  });
  const returnFocusToEditor = useRef(true);
  const callbacks = useRef({ onChange, onSave, onPosition, onLanguageError });
  callbacks.current = { onChange, onSave, onPosition, onLanguageError };
  const readSelectionRange = (): TextEditorLineRange | null => {
    const view = editor.current;
    if (!view) return null;
    const { from, to } = view.state.selection.main;
    return selectionLineRange(view.state.doc, from, to);
  };
  useImperativeHandle(ref, () => ({
    find() { if (editor.current) openSearchPanel(editor.current); },
    selectionRange: readSelectionRange,
    replaceText(next, options) {
      const view = editor.current;
      if (!view) return;
      const current = view.state.doc.toString();
      const nextText = typeof next === "string" ? next : next.toString();
      if (current === nextText) return;
      view.dispatch({
        changes: minimalChange(current, nextText),
        ...(options?.addToHistory === false ? { annotations: Transaction.addToHistory.of(false) } : {}),
      });
    },
  }), []);

  useEffect(() => {
    const language = new Compartment();
    const highlighting = new Compartment();
    const hintPortals = createHintPortals(setHints);
    const view = new EditorView({
      parent: container.current!,
      state: EditorState.create({
        doc: initialText,
        extensions: [
          hintPortals.extension, editorSetup(hintPortals.render), editorTheme, highlighting.of([]),
          gitGutter(hintPortals.render),
          search({ top: true, createPanel: view => {
            const dom = document.createElement("div");
            let query = getSearchQuery(view.state);
            return {
              dom, top: true,
              mount() { setPanel({ dom, view, query }); },
              update(update) {
                const next = getSearchQuery(update.state);
                if (!query.eq(next)) { query = next; setPanel({ dom, view, query }); }
              },
              destroy() { setPanel(null); },
            };
          } }),
          settings.of([]), language.of([]),
          EditorView.contentAttributes.of({ "aria-label": filename }),
          Prec.highest(keymap.of([{ key: "Mod-s", run: () => { callbacks.current.onSave?.(); return true; } }])),
          keymap.of([indentWithTab]),
          EditorView.updateListener.of(update => {
            if (update.docChanged) callbacks.current.onChange?.(update.state.doc.toString());
            if (update.docChanged || update.selectionSet) {
              const head = update.state.selection.main.head;
              const line = update.state.doc.lineAt(head);
              callbacks.current.onPosition({ line: line.number, column: head - line.from + 1 });
            }
          }),
        ],
      }),
    });
    editor.current = view;
    // Host appearance changes update inherited CSS variables without recreating the editor.
    const appearance = new MutationObserver(() => view.requestMeasure());
    appearance.observe(document.documentElement, { attributes: true, attributeFilter: ["style"] });
    let active = true;
    const description = LanguageDescription.matchFilename(languages, filename);
    if (description) void description.load().then(support => {
      if (active) view.dispatch({ effects: language.reconfigure(support) });
    }).catch(error => { if (active) callbacks.current.onLanguageError(error); });
    void loadEditorHighlightStyle().then(style => {
      if (active) view.dispatch({ effects: highlighting.reconfigure(syntaxHighlighting(style)) });
    }).catch(error => { if (active) callbacks.current.onLanguageError(error); });
    const frame = requestAnimationFrame(() => view.focus());
    return () => {
      active = false;
      cancelAnimationFrame(frame);
      editor.current = null;
      appearance.disconnect();
      view.destroy();
    };
  }, [filename, initialText, settings]);

  // Portal contents arrive after CodeMirror draws its hosts; measure their committed geometry.
  useLayoutEffect(() => { editor.current?.requestMeasure(); }, [hints]);

  useEffect(() => {
    editor.current?.dispatch({ effects: settings.reconfigure([
      lineWrapping ? EditorView.lineWrapping : [],
      EditorState.readOnly.of(readOnly),
      EditorView.editable.of(!readOnly),
      EditorView.contentAttributes.of(readOnly ? { tabindex: "0", "aria-readonly": "true" } : {}),
      EditorState.phrases.of(i18n.interfaceLocale === "zh-Hans" ? chinesePhrases : {}),
    ]) });
  }, [readOnly, lineWrapping, i18n.interfaceLocale, filename, initialText, settings]);

  useEffect(() => {
    editor.current?.dispatch({ effects: setGitBaseline.of({ text: gitBase, labels: {
      added: i18n.text(messages.lineAdded), modified: i18n.text(messages.lineModified), removed: i18n.text(messages.linesRemoved),
    } }) });
  }, [gitBase, i18n, filename, initialText]);

  useEffect(() => {
    const view = editor.current;
    if (!view || !navigation) return;
    const selection = resolveLineSelection(view.state.doc, navigation);
    if (!selection) return;
    view.dispatch({ selection, effects: EditorView.scrollIntoView(selection.anchor, { y: navigation.endLine === undefined ? "center" : "start" }) });
    view.focus();
  }, [navigation]);

  const readSelectedText = () => {
    const view = editor.current;
    if (!view) return "";
    const { from, to } = view.state.selection.main;
    return from < to ? view.state.doc.sliceString(from, to) : "";
  };
  const copySelection = async () => {
    const text = readSelectedText();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      editor.current?.focus();
    } catch (error) {
      console.error("Editor selection could not be copied.", error);
      toast.error(i18n.text(messages.clipboardCopyFailed));
    }
  };
  const cutSelection = async () => {
    const view = editor.current;
    if (!view || readOnly) return;
    const text = readSelectedText();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      view.dispatch(view.state.replaceSelection(""));
      view.focus();
    } catch (error) {
      console.error("Editor selection could not be cut.", error);
      toast.error(i18n.text(messages.clipboardCopyFailed));
    }
  };
  const pasteClipboard = async () => {
    const view = editor.current;
    if (!view || readOnly) return;
    try {
      const text = await navigator.clipboard.readText();
      if (!text) return;
      view.dispatch(view.state.replaceSelection(text));
      view.focus();
    } catch (error) {
      console.error("Clipboard text could not be pasted.", error);
      toast.error(i18n.text(messages.clipboardPasteFailed));
    }
  };
  const rangeLabel = `L${formatLineRangeFragment(menuState.range)}`;

  return <><ContextMenu onOpenChange={open => {
      if (!open) return;
      returnFocusToEditor.current = true;
      const view = editor.current;
      if (!view) return;
      const { from, to } = view.state.selection.main;
      setMenuState({ hasSelection: from < to, range: selectionLineRange(view.state.doc, from, to) });
    }}>
      <ContextMenuTrigger asChild>
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <div ref={container} className="min-h-0 flex-1 overflow-hidden"
            onContextMenu={event => {
              if (insidePanel(event.target)) event.stopPropagation();
            }} />
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent
        onPointerDownOutside={event => {
          if (insidePanel(event.target)) returnFocusToEditor.current = false;
        }}
        onInteractOutside={event => {
          if (insidePanel(event.target)) returnFocusToEditor.current = false;
        }}
        onCloseAutoFocus={event => {
          if (!returnFocusToEditor.current || insidePanel(document.activeElement)) return;
          event.preventDefault();
          editor.current?.focus();
        }}>
        {!readOnly && <ContextMenuItem disabled={!menuState.hasSelection} onSelect={() => { void cutSelection(); }}>
          <Scissors />{i18n.text(messages.cut)}
        </ContextMenuItem>}
        <ContextMenuItem disabled={!menuState.hasSelection} onSelect={() => { void copySelection(); }}>
          <Copy />{i18n.text(messages.copy)}
        </ContextMenuItem>
        {!readOnly && <ContextMenuItem onSelect={() => { void pasteClipboard(); }}>
          <Clipboard />{i18n.text(messages.paste)}
        </ContextMenuItem>}
        {onCopyReference && <>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={() => { onCopyReference(menuState.range); }}>
            <Link2 />{i18n.formatMessage(messages.copyReferenceLines, { lines: rangeLabel })}
          </ContextMenuItem>
        </>}
      </ContextMenuContent>
    </ContextMenu>
    {panel && createPortal(<SearchPanel view={panel.view} query={panel.query} readOnly={readOnly} />, panel.dom)}
    <HintPortals portals={hints} />
  </>;
}
