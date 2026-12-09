import { lazy, Suspense, useEffect, useState } from "react";
import { IslandPanel, useI18n, useRendererCalls, type RendererIsland, type RendererReceipt } from "@asterism-app/sdk/renderer";
import type { ResourceRef, UiText } from "@asterism-app/sdk/contracts";
import { FilePenLine } from "lucide-react";
import { Alert, AlertDescription } from "@asterism-app/ui/ui/alert";
import { Button } from "@asterism-app/ui/ui/button";
import { Spinner } from "@asterism-app/ui/ui/spinner";
import { commonMessages as uiCommonMessages } from "@asterism-app/ui/messages/common";
import { failureDisplay } from "@asterism-app/ui/error-display";
import { ResourceSource } from "@asterism-app/ui/reference-chip";
import type { TextEditorNavigation } from "../editor/navigation";
import { parseLineFragment } from "../filesystem/line-fragment";
import { commonMessages } from "../messages/common";
import { textMessages } from "../messages/text";
import { ReadNoteText } from "./contract";

const NoteEditor = lazy(() => import("./NoteEditor"));

function NoteEditorIsland({ resource, navigation, save, subscribe }: {
  resource: ResourceRef;
  navigation?: TextEditorNavigation;
  save?(text: string): Promise<RendererReceipt>;
  subscribe?(listener: () => void): () => void;
}) {
  const i18n = useI18n();
  const calls = useRendererCalls();
  const [loaded, setLoaded] = useState<{ title: string; text: string } | null>(null);
  const [error, setError] = useState<UiText | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError(null);
    setLoaded(null);
    void calls.invoke(ReadNoteText, {}, { object: resource, signal: controller.signal }).then(
      result => { if (!controller.signal.aborted) setLoaded(result); },
      failure => { if (!controller.signal.aborted) setError(failureDisplay(failure, textMessages.noteOpenFailed)); },
    );
    return () => controller.abort();
  }, [calls, resource, attempt]);

  const source = <ResourceSource resource={resource} />;
  const fallbackTitle = loaded?.title ?? i18n.text(commonMessages.kindNote);
  const loading = <IslandPanel title={fallbackTitle} source={source}>
    <p className="type-caption flex items-center gap-2" role="status"><Spinner />{i18n.text(uiCommonMessages.loading)}</p>
  </IslandPanel>;

  if (loaded) {
    return <Suspense fallback={loading}>
      <NoteEditor resource={resource} title={loaded.title} text={loaded.text} source={source}
        navigation={navigation} save={save} subscribe={subscribe} />
    </Suspense>;
  }
  return error
    ? <IslandPanel title={fallbackTitle} source={source}>
      <Alert variant="destructive"><AlertDescription className="flex flex-wrap items-center justify-between gap-2">
        {i18n.text(error)}
        <Button variant="outline" size="sm" onClick={() => setAttempt(value => value + 1)}>{i18n.text(uiCommonMessages.retry)}</Button>
      </AlertDescription></Alert>
    </IslandPanel>
    : loading;
}

export function openNoteEditor(resource: ResourceRef, island: RendererIsland, options?: {
  title?: string;
  origin?: HTMLElement | null;
  fragment?: string;
  focus?: boolean;
  save?(text: string): Promise<RendererReceipt>;
  subscribe?(listener: () => void): () => void;
}): Promise<boolean> {
  return island.open({
    key: `note:${resource.sessionId}:${resource.id}`,
    label: options?.title ?? commonMessages.kindNote,
    icon: <FilePenLine className="size-4" />,
    size: "content",
    origin: options?.origin,
    render: navigation => <NoteEditorIsland resource={resource}
      navigation={navigation?.target as TextEditorNavigation | undefined}
      save={options?.save} subscribe={options?.subscribe} />,
  }, { navigation: parseLineFragment(options?.fragment), focus: options?.focus });
}
