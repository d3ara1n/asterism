import { lazy, Suspense, useEffect, useState, type ComponentType, type ReactNode } from "react";
import { IslandPanel, useI18n, useRendererApplication, useRendererCalls, type RendererChannel } from "@asterism-app/sdk/renderer";
import type { ResourceRef, UiText } from "@asterism-app/sdk/contracts";
import type { z } from "zod";
import { File, Folder } from "lucide-react";
import { ResourceLocationActions, EmptyState, Alert, AlertDescription, Button, Spinner, commonMessages, failureDisplay, formatFileSize, ResourceSource, cn } from "@asterism-app/sdk/ui";
import type { TextEditorNavigation } from "../editor/navigation";
import type { DirectoryWatchEvent } from "./contract";
import type { ReadDirectoryFile } from "./editor-contract";
import { editorMessages as messages } from "../messages/editor";
import { mediaMessages } from "../messages/media";
import styles from "./filesystem.module.css";

import shared from "../shared/shared.module.css";
const ImageViewer = lazy(() => import("../shared/ImageViewer"));
type OpenFile = Exclude<z.infer<typeof ReadDirectoryFile.output>, { kind: "image" }>
  | { kind: "image"; mediaType: string; url: string; release(): void };

/** Resources supply their read contract, text surface, and location actions; preview availability does not determine external opening. */
export function FileView({ resource, path, readFile, TextView, navigation, openWatchChannel }: {
  resource: ResourceRef;
  path: string;
  readFile: typeof ReadDirectoryFile;
  TextView: ComponentType<{
    resource: ResourceRef;
    path: string;
    text: string;
    source: ReactNode;
    actions?: ReactNode;
    navigation?: TextEditorNavigation;
    openWatchChannel?: () => RendererChannel<{ type: "refresh" }, DirectoryWatchEvent>;
  }>;
  navigation?: TextEditorNavigation;
  openWatchChannel?: () => RendererChannel<{ type: "refresh" }, DirectoryWatchEvent>;
}) {
  const i18n = useI18n();
  const calls = useRendererCalls();
  const { files } = useRendererApplication();
  const { sessionId, id, kind } = resource;
  const [file, setFile] = useState<OpenFile | null>(null);
  const [error, setError] = useState<UiText | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const object = { sessionId, id, kind };
    setError(null); setFile(null);
    void calls.invoke(readFile, { path }, { object, signal }).then(async value => {
      if (signal.aborted) return;
      if (value.kind !== "image") { setFile(value); return; }
      const { url } = await files.preview({ file: { source: object, locator: { path } } }, value.mediaType, signal);
      if (!signal.aborted) setFile({ ...value, url, release: () => controller.abort() });
    }).catch(failure => {
      if (!signal.aborted) setError(failure?.code === "preview_too_large"
        ? mediaMessages.previewTooLarge : failureDisplay(failure, messages.readFailed));
    });
    return () => controller.abort();
  }, [calls, files, readFile, sessionId, id, kind, path, attempt]);
  const source = <ResourceSource resource={resource} />;
  const actions = <ResourceLocationActions resource={resource} location={path} />;
  const loading = <IslandPanel title={path} source={source} action={actions}><p className={cn("type-caption", shared.row)} role="status">
    <Spinner />{i18n.text(commonMessages.loading)}
  </p></IslandPanel>;
  if (file?.kind === "unsupported" || file?.kind === "directory") return <IslandPanel title={path} source={source} action={actions} layout="fill">
    <EmptyState icon={file.kind === "directory" ? <Folder /> : <File />} label={<>
      {i18n.text(file.kind === "directory" ? messages.folder : messages.previewUnavailable)}
      {file.kind === "unsupported" && <span className={styles.unsupportedDetail}>
        {formatFileSize(i18n, file.size)}
        {file.reason === "size" && <> · {i18n.text(messages.tooLarge)}</>}
      </span>}
    </>} />
  </IslandPanel>;
  if (file) return <Suspense fallback={loading}>{file.kind === "image"
    ? <ImageViewer title={path} mediaType={file.mediaType} src={file.url} source={source} actions={actions} onError={file.release} />
    : <TextView resource={resource} path={path} text={file.text} source={source} actions={actions} navigation={navigation} openWatchChannel={openWatchChannel} />}</Suspense>;
  return error ? <IslandPanel title={path} source={source} action={actions}>
    <Alert variant="destructive"><AlertDescription>{i18n.text(error)}
      <Button variant="outline" size="sm" onClick={() => setAttempt(value => value + 1)}>{i18n.text(commonMessages.retry)}</Button>
    </AlertDescription></Alert>
  </IslandPanel> : loading;
}
