import { lazy, Suspense, useCallback, useEffect, useState, type ReactNode } from "react";
import { useIsPresent } from "motion/react";
import { IslandPanel, useI18n, useRendererApplication, useRendererCalls, type RendererChannel } from "@asterism-app/sdk/renderer";
import type { HtmlPreviewMount } from "@asterism-app/sdk/renderer";
import type { ResourceRef, UiText } from "@asterism-app/sdk/contracts";
import { Code2, ExternalLink, Eye, Globe, RotateCw } from "lucide-react";
import { Alert, AlertDescription, Button, EmptyState, IconButton, Spinner, ToggleGroup, ToggleGroupItem, TooltipHint, commonMessages, failureDisplay, cn } from "@asterism-app/sdk/ui";
import type { TextEditorNavigation } from "../editor/navigation";
import { editorMessages as messages } from "../messages/editor";
import type { DirectoryWatchEvent } from "./contract";
import { subscribeDirectoryWatch } from "./directory-watch-hub";
import { ReadDirectoryFile, ResolveDirectoryLocation } from "./editor-contract";
import styles from "./filesystem.module.css";
import shared from "../shared/shared.module.css";

const FileEditor = lazy(() => import("./FileEditor"));

type HtmlViewMode = "preview" | "source";

/** Interactive preview and source editor for disk HTML files; preview injects no styles or scripts. */
export default function HtmlViewer({ resource, path, text, source, actions, navigation, openWatchChannel }: {
  resource: ResourceRef;
  path: string;
  text: string;
  source?: ReactNode;
  actions?: ReactNode;
  navigation?: TextEditorNavigation;
  openWatchChannel?: () => RendererChannel<{ type: "refresh" }, DirectoryWatchEvent>;
}) {
  const i18n = useI18n();
  const app = useRendererApplication();
  const calls = useRendererCalls();
  const present = useIsPresent();
  const { sessionId, id, kind } = resource;

  const previewService = app.directoryPreview;
  const webPreview = previewService?.network;
  // Web preview starts a temporary server and runs the page's scripts only on explicit selection.
  const [mode, setMode] = useState<HtmlViewMode>(() => navigation || !previewService || webPreview ? "source" : "preview");
  const [sourceText, setSourceText] = useState<string | null>(() => mode === "source" ? text : null);
  const [sourceError, setSourceError] = useState<UiText | null>(null);
  const [mountUrl, setMountUrl] = useState<string | null>(null);
  const [mountError, setMountError] = useState<UiText | null>(null);
  const [mountAttempt, setMountAttempt] = useState(0);
  const [reloadVersion, setReloadVersion] = useState(0);

  // Explicit line navigation always switches to the source editor so target ranges stay reachable.
  useEffect(() => {
    if (navigation) setMode("source");
  }, [navigation]);

  // Mount the enclosing directory on an isolated cross-origin preview origin while Preview mode is active.
  useEffect(() => {
    if (mode !== "preview" || !previewService) {
      setMountUrl(null);
      setMountError(null);
      return;
    }
    const controller = new AbortController();
    let activeMount: HtmlPreviewMount | null = null;
    setMountUrl(null);
    setMountError(null);

    void (async () => {
      const resolved = await calls.invoke(
        ResolveDirectoryLocation,
        { path: "." },
        { object: { sessionId, id, kind }, signal: controller.signal },
      );
      if (controller.signal.aborted) return;
      const mount = await previewService.mountDirectory(resolved.path, path, controller.signal);
      if (controller.signal.aborted) {
        await mount.dispose();
        return;
      }
      activeMount = mount;
      setMountUrl(mount.url);
    })().catch(failure => {
      if (!controller.signal.aborted) {
        setMountError(failureDisplay(failure, messages.htmlPreviewFailed));
      }
    });

    return () => {
      controller.abort();
      if (activeMount) void activeMount.dispose();
    };
  }, [mode, previewService, calls, sessionId, id, kind, path, mountAttempt]);

  // Reload the preview when files in the mounted directory change on disk (HTML, CSS, JS, assets).
  useEffect(() => {
    if (!present || mode !== "preview" || !openWatchChannel) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const watch = subscribeDirectoryWatch({ sessionId, id }, openWatchChannel, event => {
      if (event.type !== "filesChanged") return;
      clearTimeout(timer);
      timer = setTimeout(() => setReloadVersion(value => value + 1), 250);
    });
    return () => {
      clearTimeout(timer);
      watch.close();
    };
  }, [present, mode, openWatchChannel, sessionId, id]);

  // Preview shows saved files. Re-enter Source from disk, not the editor's original snapshot.
  useEffect(() => {
    if (mode !== "source" || sourceText !== null || sourceError) return;
    const controller = new AbortController();
    void calls.invoke(ReadDirectoryFile, { path }, { object: { sessionId, id, kind }, signal: controller.signal })
      .then(result => {
        if (controller.signal.aborted) return;
        if (result.kind === "text") setSourceText(result.text);
        else setSourceError(messages.unsupported);
      }, failure => {
        if (!controller.signal.aborted) setSourceError(failureDisplay(failure, messages.readFailed));
      });
    return () => controller.abort();
  }, [mode, sourceText, sourceError, calls, path, sessionId, id, kind]);

  const switchMode = useCallback((next: string) => {
    if (next !== "preview" && next !== "source") return;
    if (next === "preview") {
      setSourceText(null);
      setSourceError(null);
    }
    setMode(next);
  }, []);

  const modeSwitch = (previewDisabled = false) => <ToggleGroup type="single" size="sm" value={mode} onValueChange={switchMode}
    aria-label={i18n.text(messages.htmlViewMode)}>
    <TooltipHint content={previewDisabled ? i18n.text(messages.htmlSaveBeforePreview) : undefined}>
      <ToggleGroupItem value="preview" disabled={previewDisabled}>
        <Eye data-icon="inline-start" />{i18n.text(messages.htmlPreviewTab)}
      </ToggleGroupItem>
    </TooltipHint>
    <ToggleGroupItem value="source">
      <Code2 data-icon="inline-start" />{i18n.text(messages.htmlSourceTab)}
    </ToggleGroupItem>
  </ToggleGroup>;

  if (mode === "source") {
    const loading = <IslandPanel title={path} source={source} action={<>{modeSwitch()}{actions}</>}>
      <p className={cn("type-caption", shared.row)} role="status"><Spinner />{i18n.text(commonMessages.loading)}</p>
    </IslandPanel>;
    if (sourceError) return <IslandPanel title={path} source={source} action={<>{modeSwitch()}{actions}</>}>
      <Alert variant="destructive"><AlertDescription>{i18n.text(sourceError)}
        <Button variant="outline" size="sm" onClick={() => setSourceError(null)}>{i18n.text(commonMessages.retry)}</Button>
      </AlertDescription></Alert>
    </IslandPanel>;
    if (sourceText === null) return loading;
    return <Suspense fallback={loading}>
      <FileEditor
        resource={resource}
        path={path}
        text={sourceText}
        source={source}
        actions={({ dirty, saving }) => <>{modeSwitch(dirty || saving)}{actions}</>}
        navigation={navigation}
        openWatchChannel={openWatchChannel}
      />
    </Suspense>;
  }

  if (!previewService) {
    return <IslandPanel title={path} source={source} layout="fill" action={<>{modeSwitch()}{actions}</>}>
      <EmptyState
        icon={<Globe />}
        label={i18n.text(messages.previewUnavailable)}
        action={<Button variant="outline" size="sm" onClick={() => switchMode("source")}>
          <Code2 data-icon="inline-start" />{i18n.text(messages.htmlSourceTab)}
        </Button>}
      />
    </IslandPanel>;
  }

  // A cross-origin iframe cannot reliably report an unreachable preview port.
  const toolbar = webPreview && mountUrl && <div className={cn("type-caption", shared.row, shared.muted)}>
    <Button asChild variant="link">
      <a href={mountUrl} target="_blank" rel="noopener noreferrer">
        <ExternalLink data-icon="inline-start" />{i18n.text(messages.htmlOpenInTab)}
      </a>
    </Button>
    <span>{i18n.text(messages.htmlLinkLifetime)} {i18n.text(messages.htmlPreviewPortHint)}</span>
  </div>;
  return <IslandPanel title={path} source={source} layout="fill" toolbar={toolbar} action={<>
    {modeSwitch()}
    <IconButton label={i18n.text(messages.externalReload)} disabled={!mountUrl}
      onClick={() => setReloadVersion(value => value + 1)}><RotateCw /></IconButton>
    {actions}
  </>}>
    {mountError ? <div className={styles.htmlPreviewError}>
      <Alert variant="destructive"><AlertDescription>{i18n.text(mountError)}
        {webPreview && <p>{i18n.text(messages.htmlPreviewPortHint)}</p>}
        <Button variant="outline" size="sm" onClick={() => setMountAttempt(value => value + 1)}>{i18n.text(commonMessages.retry)}</Button>
      </AlertDescription></Alert>
    </div> : !mountUrl ? <div className={styles.htmlPreviewLoading}>
      <p className={cn("type-caption", shared.row)} role="status"><Spinner />{i18n.text(commonMessages.loading)}</p>
    </div> : <iframe
      key={`${mountUrl}#${reloadVersion}`}
      src={mountUrl}
      title={path}
      sandbox="allow-scripts allow-same-origin allow-forms allow-modals"
      className={styles.htmlFrame}
    />}
  </IslandPanel>;
}
