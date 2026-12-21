import { useIsPresent } from "motion/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { GitCompare } from "lucide-react";
import { useI18n, useRendererCalls, useRendererIsland, type RendererChannel } from "@asterism-app/sdk/renderer";
import type { ResourceRef } from "@asterism-app/sdk/contracts";
import { toast } from "sonner";
import { Alert, AlertDescription, Button, IconButton } from "@asterism-app/sdk/ui";
import { EditorIsland, type EditorActions, type EditorIslandHandle } from "../editor/EditorIsland";
import type { TextEditorLineRange, TextEditorNavigation } from "../editor/navigation";
import { editorDocument, parseEditorText, serializeEditorText } from "../editor/text-format";
import { editorMessages as messages } from "../messages/editor";
import { filesystemMessages } from "../messages/filesystem";
import type { DirectoryWatchEvent, GitChange } from "./contract";
import { subscribeDirectoryWatch } from "./directory-watch-hub";
import { ReadDirectoryFile, ReadDirectoryGitBase, SaveDirectoryText } from "./editor-contract";
import { formatDirectoryReference } from "./line-fragment";
import { openDirectoryDiff } from "./open-diff";
import styles from "./filesystem.module.css";

import shared from "../shared/shared.module.css";
function parentDirectoryOf(path: string): string {
  const normalized = path.replaceAll("\\", "/").replace(/^\/+|\/+$/gu, "");
  const slash = normalized.lastIndexOf("/");
  return slash < 0 ? "" : normalized.slice(0, slash);
}

/** Files retain their text format, refresh their Git baseline, and stay synchronized with external disk changes. */
export default function FileEditor({ resource, path, text, source, actions, navigation, openWatchChannel }: {
  resource: ResourceRef;
  path: string;
  text: string;
  source?: ReactNode;
  actions?: EditorActions;
  navigation?: TextEditorNavigation;
  openWatchChannel?: () => RendererChannel<{ type: "refresh" }, DirectoryWatchEvent>;
}) {
  const i18n = useI18n();
  const calls = useRendererCalls();
  const island = useRendererIsland();
  const present = useIsPresent();
  const editorRef = useRef<EditorIslandHandle>(null);

  const [initial] = useState(() => {
    const { content, format } = parseEditorText(text, "lf");
    return { doc: editorDocument(content), content, format };
  });

  const formatRef = useRef(initial.format);
  const lastDiskTextRef = useRef(text);
  const pendingDiskTextRef = useRef<string | null>(null);
  const savedRef = useRef(initial.content);
  const currentContentRef = useRef(initial.content);

  const [formatSeparator, setFormatSeparator] = useState(initial.format.lineSeparator);
  const [saved, setSaved] = useState(initial.content);
  const [gitVersion, setGitVersion] = useState(0);
  const [gitChange, setGitChange] = useState<GitChange | null>(null);
  const [gitBase, setGitBase] = useState<string | null>(null);
  const [gitFailed, setGitFailed] = useState(false);
  const [externalNotice, setExternalNotice] = useState<"changed" | "deleted" | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void calls.invoke(ReadDirectoryGitBase, { path }, { object: resource, signal: controller.signal }).then(result => {
      if (controller.signal.aborted) return;
      setGitBase(result.text === null ? null : parseEditorText(result.text, "lf").content);
      setGitFailed(false);
    }).catch(failure => {
      if (controller.signal.aborted) return;
      console.error("Editor Git baseline could not be read.", failure);
      setGitBase(null); setGitFailed(true);
    });
    return () => controller.abort();
  }, [calls, resource, path, saved, gitVersion]);

  const applyDiskText = (rawText: string) => {
    const parsed = parseEditorText(rawText, "lf");
    formatRef.current = parsed.format;
    lastDiskTextRef.current = rawText;
    pendingDiskTextRef.current = null;
    savedRef.current = parsed.content;
    currentContentRef.current = parsed.content;
    setFormatSeparator(parsed.format.lineSeparator);
    setSaved(parsed.content);
    setExternalNotice(null);
    editorRef.current?.replaceText(editorDocument(parsed.content), { addToHistory: false });
  };

  useEffect(() => {
    if (!present || !openWatchChannel) return;
    const parentDir = parentDirectoryOf(path);
    let checkTimer: ReturnType<typeof setTimeout> | undefined;
    let checkController: AbortController | null = null;

    const checkDisk = () => {
      checkController?.abort();
      const controller = new AbortController();
      checkController = controller;
      void calls.invoke(ReadDirectoryFile, { path }, { object: resource, signal: controller.signal }).then(result => {
        if (controller.signal.aborted) return;
        if (result.kind !== "text") return;
        if (result.text === lastDiskTextRef.current) {
          pendingDiskTextRef.current = null;
          setExternalNotice(null);
          return;
        }
        const dirty = currentContentRef.current !== savedRef.current;
        if (!dirty) {
          applyDiskText(result.text);
        } else {
          pendingDiskTextRef.current = result.text;
          setExternalNotice("changed");
        }
      }, failure => {
        if (controller.signal.aborted) return;
        const code = failure && typeof failure === "object" && "code" in failure ? String(failure.code) : "";
        if (code === "path_not_found" || code === "not_found") {
          setExternalNotice("deleted");
        }
      });
    };

    const watch = subscribeDirectoryWatch(resource, openWatchChannel, event => {
      if (event.type === "gitStatus") {
        const matched = event.summary?.files.find(file => file.path === path) ?? null;
        setGitChange(matched);
        setGitVersion(value => value + 1);
      } else if (event.type === "filesChanged" && event.parents.some(p => p === "" || p === parentDir || parentDir.startsWith(`${p}/`))) {
        clearTimeout(checkTimer);
        checkTimer = setTimeout(checkDisk, 250);
      }
    });

    return () => {
      clearTimeout(checkTimer);
      checkController?.abort();
      watch.close();
    };
  }, [present, openWatchChannel, resource, path, calls]);

  const copyReference = (range: TextEditorLineRange) => {
    const markdown = formatDirectoryReference(resource.id, path, range);
    void navigator.clipboard.writeText(markdown).then(
      () => { toast.success(i18n.text(messages.referenceCopied)); },
      () => { toast.error(i18n.text(messages.referenceCopyFailed)); },
    );
  };

  const diffAction = openWatchChannel && gitChange ? (
    <IconButton
      label={i18n.text(filesystemMessages.diffOpen)}
      onClick={event => {
        const scope = gitChange.unstaged ? "unstaged" : gitChange.staged ? "staged" : "all";
        void openDirectoryDiff({ resource, path, island, openWatchChannel, scope, origin: event.currentTarget });
      }}>
      <GitCompare />
    </IconButton>
  ) : null;

  const banner = externalNotice ? (
    <Alert variant={externalNotice === "deleted" ? "destructive" : "default"} className={styles.externalBanner}>
      <AlertDescription className={styles.externalBannerBody}>
        <span>{i18n.text(externalNotice === "deleted" ? messages.externalDeleted : messages.externalChanged)}</span>
        <div className={shared.rowSm}>
          {externalNotice === "changed" && pendingDiskTextRef.current !== null && (
            <Button type="button" size="xs" variant="outline" onClick={() => {
              if (pendingDiskTextRef.current !== null) applyDiskText(pendingDiskTextRef.current);
            }}>
              {i18n.text(messages.externalReload)}
            </Button>
          )}
          <Button type="button" size="xs" variant="ghost" onClick={() => {
            if (pendingDiskTextRef.current !== null) {
              lastDiskTextRef.current = pendingDiskTextRef.current;
              pendingDiskTextRef.current = null;
            }
            setExternalNotice(null);
          }}>
            {i18n.text(messages.dismiss)}
          </Button>
        </div>
      </AlertDescription>
    </Alert>
  ) : null;

  return <EditorIsland
    ref={editorRef}
    title={path}
    source={source}
    actions={state => <>{diffAction}{typeof actions === "function" ? actions(state) : actions}</>}
    banner={banner}
    filename={path}
    text={initial.doc}
    gitBase={gitBase}
    navigation={navigation}
    onChange={next => { currentContentRef.current = next; }}
    onCopyReference={copyReference}
    status={gitFailed ? i18n.text(messages.gitFailed) : null}
    format={<>UTF-8 · {formatSeparator === "\r\n" ? "CRLF" : formatSeparator === "\r" ? "CR" : "LF"}</>}
    onSave={async content => {
      const serialized = serializeEditorText(content, formatRef.current);
      const previousDiskText = lastDiskTextRef.current;
      lastDiskTextRef.current = serialized;
      try {
        await calls.invoke(SaveDirectoryText, { path, text: serialized }, { object: resource });
      } catch (error) {
        lastDiskTextRef.current = previousDiskText;
        throw error;
      }
      savedRef.current = content;
      pendingDiskTextRef.current = null;
      setExternalNotice(null);
      setSaved(content);
    }} />;
}
