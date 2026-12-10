import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useIsPresent } from "motion/react";
import { IslandPanel, useI18n, useRendererApplication, useRendererCalls, type RendererChannel } from "@asterism-app/sdk/renderer";
import type { HtmlPreviewMount } from "@asterism-app/sdk/renderer";
import type { ResourceRef, UiText } from "@asterism-app/sdk/contracts";
import { Code2, Eye, Globe, RotateCw } from "lucide-react";
import { Alert, AlertDescription, Button, EmptyState, IconButton, Spinner, ToggleGroup, ToggleGroupItem, commonMessages, failureDisplay, cn } from "@asterism-app/sdk/ui";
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

  const [mode, setMode] = useState<HtmlViewMode>(() => (navigation ? "source" : "preview"));
  const [sourceText, setSourceText] = useState(text);
  const [sourceVersion, setSourceVersion] = useState(0);
  const [refreshingSource, setRefreshingSource] = useState(false);
  const [mountUrl, setMountUrl] = useState<string | null>(null);
  const [mountError, setMountError] = useState<UiText | null>(null);
  const [mountAttempt, setMountAttempt] = useState(0);
  const [reloadVersion, setReloadVersion] = useState(0);
  const staleSourceRef = useRef(false);

  // Explicit line navigation always switches to the source editor so target ranges stay reachable.
  useEffect(() => {
    if (navigation) setMode("source");
  }, [navigation]);

  useEffect(() => {
    setSourceText(text);
    setSourceVersion(value => value + 1);
    staleSourceRef.current = false;
  }, [text, path]);

  const previewService = app.htmlPreview;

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
      const mount = await previewService.mountDirectory(resolved.path, path);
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
      staleSourceRef.current = true;
      clearTimeout(timer);
      timer = setTimeout(() => setReloadVersion(value => value + 1), 250);
    });
    return () => {
      clearTimeout(timer);
      watch.close();
    };
  }, [present, mode, openWatchChannel, sessionId, id]);

  // Refresh disk text with proper cancellation before mounting FileEditor if the file changed during Preview mode.
  useEffect(() => {
    if (mode !== "source" || !staleSourceRef.current) return;
    const controller = new AbortController();
    setRefreshingSource(true);
    void calls.invoke(ReadDirectoryFile, { path }, { object: { sessionId, id, kind }, signal: controller.signal })
      .then(result => {
        if (controller.signal.aborted) return;
        staleSourceRef.current = false;
        if (result.kind === "text") {
          setSourceText(result.text);
          setSourceVersion(value => value + 1);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) staleSourceRef.current = false;
      })
      .finally(() => {
        if (!controller.signal.aborted) setRefreshingSource(false);
      });
    return () => {
      controller.abort();
      setRefreshingSource(false);
    };
  }, [mode, calls, path, sessionId, id, kind]);

  const switchMode = useCallback((next: string) => {
    if (next !== "preview" && next !== "source") return;
    setMode(next);
  }, []);

  const modeSwitch = <ToggleGroup type="single" size="sm" value={mode} onValueChange={switchMode}
    aria-label={i18n.text(messages.htmlViewMode)}>
    <ToggleGroupItem value="preview">
      <Eye data-icon="inline-start" />{i18n.text(messages.htmlPreviewTab)}
    </ToggleGroupItem>
    <ToggleGroupItem value="source">
      <Code2 data-icon="inline-start" />{i18n.text(messages.htmlSourceTab)}
    </ToggleGroupItem>
  </ToggleGroup>;

  if (mode === "source") {
    const loading = <IslandPanel title={path} source={source} action={<>{modeSwitch}{actions}</>}>
      <p className={cn("type-caption", shared.row)} role="status"><Spinner />{i18n.text(commonMessages.loading)}</p>
    </IslandPanel>;
    if (refreshingSource) return loading;
    return <Suspense fallback={loading}>
      <FileEditor
        key={`${path}:${sourceVersion}`}
        resource={resource}
        path={path}
        text={sourceText}
        source={source}
        actions={<>{modeSwitch}{actions}</>}
        navigation={navigation}
        openWatchChannel={openWatchChannel}
      />
    </Suspense>;
  }

  if (!previewService) {
    return <IslandPanel title={path} source={source} layout="fill" action={<>{modeSwitch}{actions}</>}>
      <EmptyState
        icon={<Globe />}
        label={i18n.text(messages.htmlPreviewDesktopOnly)}
        action={<Button variant="outline" size="sm" onClick={() => switchMode("source")}>
          <Code2 data-icon="inline-start" />{i18n.text(messages.htmlSourceTab)}
        </Button>}
      />
    </IslandPanel>;
  }

  return <IslandPanel title={path} source={source} layout="fill" action={<>
    {modeSwitch}
    <IconButton label={i18n.text(messages.externalReload)} disabled={!mountUrl}
      onClick={() => setReloadVersion(value => value + 1)}><RotateCw /></IconButton>
    {actions}
  </>}>
    {mountError ? <div className={styles.htmlPreviewError}>
      <Alert variant="destructive"><AlertDescription>{i18n.text(mountError)}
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
