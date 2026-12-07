import { useEffect, useState } from "react";
import { useRendererCalls, type RendererReceipt } from "@asterism-app/sdk/renderer";
import type { ResourceRef } from "@asterism-app/sdk/contracts";
import { EditorIsland } from "../editor/EditorIsland";
import { parseEditorText, serializeEditorText } from "../editor/text-format";
import { ReadNoteText } from "./contract";

export default function NoteEditor({ resource, title, text, save, subscribe }: {
  resource: ResourceRef;
  title: string;
  text: string;
  save(text: string): Promise<RendererReceipt>;
  subscribe(listener: () => void): () => void;
}) {
  const calls = useRendererCalls();
  const [initial] = useState(() => parseEditorText(text));
  const [currentTitle, setCurrentTitle] = useState(title);
  const [savedText, setSavedText] = useState<string | null>(text);

  useEffect(() => {
    let active = true;
    let controller: AbortController | null = null;
    const sync = () => {
      controller?.abort();
      const next = new AbortController();
      controller = next;
      void calls.invoke(ReadNoteText, {}, { object: resource, signal: next.signal }).then(
        latest => {
          if (!active || next.signal.aborted) return;
          setCurrentTitle(latest.title);
          setSavedText(latest.text);
        },
        () => {
          if (!active || next.signal.aborted) return;
          setSavedText(null);
        },
      );
    };
    const unsubscribe = subscribe(sync);
    return () => {
      active = false;
      controller?.abort();
      unsubscribe();
    };
  }, [calls, resource, subscribe]);

  return <EditorIsland title={currentTitle} filename="note.md" text={initial.content}
    isDirty={content => savedText === null || serializeEditorText(content, initial.format) !== savedText}
    onSave={async content => {
      const serialized = serializeEditorText(content, initial.format);
      const receipt = await save(serialized);
      if (!receipt.ok) throw Object.assign(new Error(receipt.error.message), receipt.error);
      setSavedText(serialized);
    }} />;
}
