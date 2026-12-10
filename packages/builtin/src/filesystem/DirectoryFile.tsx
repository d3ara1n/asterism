import { lazy, useCallback } from "react";
import type { RendererResourceOpenContext } from "@asterism-app/sdk/renderer";
import type { ResourceRef } from "@asterism-app/sdk/contracts";
import type { TextEditorNavigation } from "../editor/navigation";
import { DirectoryWatch } from "./contract";
import { ReadDirectoryFile } from "./editor-contract";
import { FileView } from "./FileView";

const FileEditor = lazy(() => import("./FileEditor"));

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
  return <FileView
    resource={resource}
    path={path || "."}
    readFile={ReadDirectoryFile}
    TextView={FileEditor}
    navigation={navigation}
    openWatchChannel={openChannel ? openWatchChannel : undefined}
  />;
}
