import { imageFilename } from "../shared/image";
import { ResourceLocationActions, TooltipHint, ToolHeader, useToolResourceSubject, prepareCodeView } from "@asterism-app/sdk/ui";
import { fileReferenceProvider } from "./reference-provider";
import { SearchDirectoryReferences } from "./search-contract";
import { lazy } from "react";
import { useI18n, useRendererResource, creationEntry, cardRenderer, toolRenderer, CardHeader, type RendererModule, type ToolRenderProps } from "@asterism-app/sdk/renderer";
import type { z } from "zod";
import { Copy, Eye, Folder, FileSymlink, FileText, FileDown, FilePenLine, FilePlus2, Info, ListTree, Replace, Trash2 } from "lucide-react";

import { filesystemMessages } from "../messages/filesystem";
import { textMessages } from "../messages/text";
import { textReadViews, textWriteViews, textEditViews, textReplaceViews } from "../text-view";
import { inputText } from "../shared/tool-preview";
import { Directory, CreateDirectory, DirectoryView, DirectoryChildren, DirectoryWatch, DirectoryList, DirectoryMetadata, DirectoryRead, DirectoryEdit, DirectoryWrite, DirectorySave, DirectoryReplace, DirectoryDelete, DirectoryMove, DirectoryCopy, DirectorySee } from "./contract";
import { FilePreview } from "../shared/attachments";
import { mediaMessages } from "../messages/media";
import { RenameDirectoryEntry, ResolveDirectoryLocation, SearchDirectoryPaths } from "./editor-contract";
import { DirectoryInput } from "./creation";
import { execToolRenderer } from "./exec-view";
import { useTreeStore } from "./tree-store";
import { subscribeDirectoryWatch } from "./directory-watch-hub";
import { deferTreeView, FileTreeBody, FileTreeActions, FileTreeChanges } from "./FileTree";
import { searchToolRenderers } from "./search-view";
import { listViews } from "./list-view";
import { inspectPathRenderer } from "./inspection-view";
import { fileOpener } from "./open-file";
import { directoryFileLocation, parseLineFragment } from "./line-fragment";

import { directoryCard as appearance } from "../shared/card-appearance.ts";
import shared from "../shared/shared.module.css";
const DirectoryFile = lazy(() => import("./DirectoryFile"));
const openDirectoryFile = fileOpener(DirectoryFile, parseLineFragment);

type SeeProps = ToolRenderProps<z.infer<typeof DirectorySee.schema>>;
function SeeHeader({ target, invocation }: SeeProps) {
  const i18n = useI18n();
  const path = inputText(target, "path");
  return <ToolHeader label={i18n.formatMessage(filesystemMessages.toolDirectorySee)}
    subject={useToolResourceSubject(invocation.resource)}
    summary={path && <TooltipHint content={path}><span className={shared.mono}>{path}</span></TooltipHint>} />;
}
function SeeBody({ result }: SeeProps) {
  const object = useRendererResource();
  const data = result?.data;
  return data ? <FilePreview part={{ kind: "file", file: data.image, mediaType: data.mediaType, filename: imageFilename(data.path, data.mediaType) }} content={object.content} /> : null;
}
const seeView = { headerRenderer: SeeHeader, bodyRenderer: SeeBody };

type DeleteProps = ToolRenderProps<z.infer<typeof DirectoryDelete.schema>>;
function DeleteHeader({ target, invocation, result }: DeleteProps) {
  const i18n = useI18n();
  const path = result?.data?.path ?? inputText(target, "path");
  return <ToolHeader label={i18n.formatMessage(filesystemMessages.toolDirectoryDelete)}
    subject={useToolResourceSubject(invocation.resource)}
    summary={path && <TooltipHint content={path}><span className={shared.mono}>{path}</span></TooltipHint>} />;
}
const deleteViews = { input: { headerRenderer: DeleteHeader }, execution: { headerRenderer: DeleteHeader }, result: { headerRenderer: DeleteHeader } };

type TransferProps = ToolRenderProps<z.infer<typeof DirectoryMove.schema>>;
function TransferHeader({ label, target, invocation, result }: TransferProps & { label: string }) {
  const from = result?.data?.from ?? inputText(target, "from");
  const to = result?.data?.to ?? inputText(target, "to");
  const summary = from && to ? `${from} → ${to}` : from ?? to;
  return <ToolHeader label={label}
    subject={useToolResourceSubject(invocation.resource)}
    summary={summary && <TooltipHint content={summary}><span className={shared.mono}>{summary}</span></TooltipHint>} />;
}
function MoveHeader(props: TransferProps) {
  const i18n = useI18n();
  return <TransferHeader {...props} label={i18n.formatMessage(filesystemMessages.toolDirectoryMove)} />;
}
function CopyHeader(props: TransferProps) {
  const i18n = useI18n();
  return <TransferHeader {...props} label={i18n.formatMessage(filesystemMessages.toolDirectoryCopy)} />;
}
const moveViews = { input: { headerRenderer: MoveHeader }, execution: { headerRenderer: MoveHeader }, result: { headerRenderer: MoveHeader } };
const copyViews = { input: { headerRenderer: CopyHeader }, execution: { headerRenderer: CopyHeader }, result: { headerRenderer: CopyHeader } };

const useDirectoryTree = (part: "header" | "body") => useTreeStore("asterism.builtin/directory-tree", part, (calls, { ref, openChannel }) => ({
  children: (path, signal) => calls.invoke(DirectoryChildren, { path }, { object: ref, signal }),
  watch: receive => subscribeDirectoryWatch(ref, () => openChannel(DirectoryWatch), receive),
  rename: (path, name, signal) => calls.invoke(RenameDirectoryEntry, { path, name }, { object: ref, signal }),
  search: (query, signal) => calls.invoke(SearchDirectoryPaths, { query, limit: 200 }, { object: ref, signal }),
}));

function DirectoryTreeHeader() {
  const { store, state } = useDirectoryTree("header");
  const { ref } = useRendererResource();
  return <CardHeader summary={state.changes ? <FileTreeChanges state={state} /> : undefined} actions={<>
    <FileTreeActions store={store} state={state} />
    <ResourceLocationActions resource={ref} location="" />
  </>} />;
}

function DirectoryTreeBody({ data }: { data: { path: string } }) {
  const { store, state } = useDirectoryTree("body");
  return <FileTreeBody store={store} state={state} rowMenu directoryPath={data.path} />;
}

export default {
  prepare: prepareCodeView,
  resources: [{ kind: Directory.kind, label: filesystemMessages.directory, icon: <Folder size={16} />, card: appearance, referenceTargets: fileReferenceProvider(SearchDirectoryReferences),
    open: (location, context) => openDirectoryFile(directoryFileLocation(location), context),
    async locationFiles(location, { resource, calls, signal }) {
      const { path, directory, filename } = await calls.invoke(ResolveDirectoryLocation, { path: location }, { object: resource, signal });
      return { hostPath: { path, directory }, ...(filename ? { file: { filename, ref: { source: resource, locator: { path: location } } } } : {}) };
    },
  }],
  cards: [cardRenderer(DirectoryView, {
    ...appearance,
    Body: deferTreeView(DirectoryTreeBody),
    Header: deferTreeView(DirectoryTreeHeader),
  })],
  tools: [
    inspectPathRenderer,
    toolRenderer(DirectoryMetadata, { label: filesystemMessages.toolDirectoryMetadata, icon: <Info /> }),
    toolRenderer(DirectorySave, { label: mediaMessages.save, icon: <FileDown /> }),
    ...searchToolRenderers,
    execToolRenderer,
    toolRenderer(DirectoryRead, {
      label: textMessages.toolTextRead, icon: <FileText size={14} />,
      ...textReadViews,
    }),
    toolRenderer(DirectoryEdit, {
      label: textMessages.toolTextEdit, icon: <FilePenLine size={14} />,
      ...textEditViews,
    }),
    toolRenderer(DirectoryReplace, {
      label: textMessages.toolTextReplace, icon: <Replace size={14} />,
      ...textReplaceViews,
    }),
    toolRenderer(DirectoryWrite, {
      label: textMessages.toolTextWrite, icon: <FilePlus2 size={14} />,
      ...textWriteViews,
    }),
    toolRenderer(DirectoryDelete, {
      label: filesystemMessages.toolDirectoryDelete, icon: <Trash2 size={14} />,
      ...deleteViews,
    }),
    toolRenderer(DirectoryMove, {
      label: filesystemMessages.toolDirectoryMove, icon: <FileSymlink size={14} />,
      ...moveViews,
    }),
    toolRenderer(DirectoryCopy, {
      label: filesystemMessages.toolDirectoryCopy, icon: <Copy size={14} />,
      ...copyViews,
    }),
    toolRenderer(DirectorySee, {
      label: filesystemMessages.toolDirectorySee, icon: <Eye size={14} />,
      input: { headerRenderer: SeeHeader }, execution: { headerRenderer: SeeHeader }, result: seeView,
    }),
    toolRenderer(DirectoryList, {
      label: filesystemMessages.toolDirectoryList,
      icon: <ListTree size={14} />,
      ...listViews,
    }),
  ],
  creations: [creationEntry(CreateDirectory, { id: "asterism.builtin/directory.local", label: filesystemMessages.directoryLabel, icon: <Folder size={16} />, group: "resources", InputView: DirectoryInput,
    triggers: { menu: {}, drop: { accepts: { files: { directories: true } }, toInput: item => item.kind === "file" && item.directory && item.path ? { path: item.path } : null } } })],
} satisfies RendererModule;
