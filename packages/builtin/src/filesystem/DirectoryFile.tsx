import { lazy, useCallback } from "react";
import type { RendererResourceOpenContext } from "@asterism-app/sdk/renderer";
import type { ResourceRef } from "@asterism-app/sdk/contracts";
import type { TextEditorNavigation } from "../editor/navigation";
import { DirectoryWatch } from "./contract";
import { ReadDirectoryFile } from "./editor-contract";
import { FileView } from "./FileView";
import { isHtmlFilePath } from "./html-preview";

const FileEditor = lazy(() => import("./FileEditor"));
const HtmlViewer = lazy(() => import("./HtmlViewer"));

export default function DirectoryFile({ resource, path, navigation, openChannel }: {
  resource: ResourceRef;
  path: string;
  navigation?: TextEditorNavigation;
  openChannel?: RendererResourceOpenContext["openChannel"];
}) {
  const openWatchChannel = useCallback(
    () => openChannel!(DirectoryWatch),
    [openChannel],
  );
  const resolvedPath = path || ".";
  return <FileView
    resource={resource}
    path={resolvedPath}
    readFile={ReadDirectoryFile}
    TextView={isHtmlFilePath(resolvedPath) ? HtmlViewer : FileEditor}
    navigation={navigation}
    openWatchChannel={openChannel ? openWatchChannel : undefined}
  />;
}
