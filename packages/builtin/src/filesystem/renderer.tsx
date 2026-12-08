import { ResourceLocationActions } from "@asterism-app/ui/resource-location-actions";
import { fileReferenceProvider } from "./reference-provider";
import { SearchDirectoryReferences } from "./search-contract";
import { TooltipHint } from "@asterism-app/ui/tooltip-hint";
import { lazy } from "react";
import { useI18n, useRendererObject, creationEntry, cardRenderer, toolRenderer, CardHeader, type RendererModule, type ToolRenderProps } from "@asterism-app/sdk/renderer";
import type { z } from "zod";
import { Copy, Eye, Folder, FileSymlink, FileText, FileDown, FilePenLine, FilePlus2, Info, ListTree, Replace, Trash2 } from "lucide-react";

import { ToolHeader } from "@asterism-app/ui/tool-header";
import { useToolResourceSubject } from "@asterism-app/ui/tool-content";
import { filesystemMessages } from "../messages/filesystem";
import { textMessages } from "../messages/text";
import { prepareCodeView } from "@asterism-app/ui/code-view";
import { textReadViews, textWriteViews, textEditViews, textReplaceViews } from "../text-view";
import { inputText } from "../shared/tool-preview";
import { Directory, CreateDirectory, DirectoryView, DirectoryChildren, DirectoryWatch, DirectoryList, DirectoryMetadata, DirectoryRead, DirectoryEdit, DirectoryWrite, DirectorySave, DirectoryReplace, DirectoryDelete, DirectoryMove, DirectoryCopy, DirectorySee } from "./contract";
import { FilePreview } from "../shared/attachments";
import { mediaMessages } from "../messages/media";
import { RenameDirectoryEntry, ResolveDirectoryLocation } from "./editor-contract";
import { DirectoryInput } from "./creation";
import { execToolRenderer } from "./exec-view";
import { useTreeStore } from "./tree-store";
import { openDirectoryWatch } from "./watch-client";
import { FileTreeBody, FileTreeActions, FileTreeChanges } from "./FileTree";
import { searchToolRenderers } from "./search-view";
import { listViews } from "./list-view";
import { inspectPathRenderer } from "./inspection-view";
import { fileOpener } from "./open-file";
import { directoryFileLocation, parseLineFragment } from "./line-fragment";
import { openTabbedDirectoryItem } from "./TabbedEditorIsland";
import { BuiltinSettings } from "../settings/contract";

import { directoryCard as appearance } from "../shared/card-appearance.ts";
const DirectoryFile = lazy(() => import("./DirectoryFile"));
const openStandaloneDirectoryFile = fileOpener(DirectoryFile, parseLineFragment);
const openDirectoryFile: typeof openStandaloneDirectoryFile = (path, context) => {
  if (context.config?.(BuiltinSettings).tabbedFileEditor) {
    return openTabbedDirectoryItem(context.island, {
      kind: "file", resource: context.resource, path, navigation: parseLineFragment(context.fragment),
    }, context.origin);
  }
  return openStandaloneDirectoryFile(path, context);
};

type SeeProps = ToolRenderProps<z.infer<typeof DirectorySee.schema>>;
function SeeHeader({ target, invocation }: SeeProps) {
  const i18n = useI18n();
  const path = inputText(target, "path");
  return <ToolHeader label={i18n.formatMessage(filesystemMessages.toolDirectorySee)}
    subject={useToolResourceSubject(invocation.resource)}
    summary={path && <TooltipHint content={path}><span className="font-mono">{path}</span></TooltipHint>} />;
}
function SeeBody({ result }: SeeProps) {
  const object = useRendererObject();
  const data = result?.data;
  return data ? <FilePreview part={{ kind: "file", file: data.image, mediaType: data.mediaType, filename: data.path }} content={object.content} /> : null;
}
const seeView = { headerRenderer: SeeHeader, bodyRenderer: SeeBody };

type DeleteProps = ToolRenderProps<z.infer<typeof DirectoryDelete.schema>>;
function DeleteHeader({ target, invocation, result }: DeleteProps) {
  const i18n = useI18n();
  const path = result?.data?.path ?? inputText(target, "path");
  return <ToolHeader label={i18n.formatMessage(filesystemMessages.toolDirectoryDelete)}
    subject={useToolResourceSubject(invocation.resource)}
    summary={path && <TooltipHint content={path}><span className="font-mono">{path}</span></TooltipHint>} />;
}
const deleteViews = { input: { headerRenderer: DeleteHeader }, execution: { headerRenderer: DeleteHeader }, result: { headerRenderer: DeleteHeader } };

type TransferProps = ToolRenderProps<z.infer<typeof DirectoryMove.schema>>;
function TransferHeader({ label, target, invocation, result }: TransferProps & { label: string }) {
  const from = result?.data?.from ?? inputText(target, "from");
  const to = result?.data?.to ?? inputText(target, "to");
  const summary = from && to ? `${from} → ${to}` : from ?? to;
  return <ToolHeader label={label}
    subject={useToolResourceSubject(invocation.resource)}
    summary={summary && <TooltipHint content={summary}><span className="font-mono">{summary}</span></TooltipHint>} />;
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

const useDirectoryTree = () => useTreeStore("asterism.builtin/directory-tree", (calls, ref, object) => ({
  children: (path, signal) => calls.invoke(DirectoryChildren, { path }, { object: ref, signal }),
  watch: receive => openDirectoryWatch(() => object.openChannel(DirectoryWatch), receive),
  rename: (path, name, signal) => calls.invoke(RenameDirectoryEntry, { path, name }, { object: ref, signal }),
}));

function DirectoryTreeHeader() {
  const { store, state } = useDirectoryTree();
  const { ref } = useRendererObject();
  return <CardHeader summary={state.changes ? <FileTreeChanges state={state} /> : undefined} actions={<>
    <FileTreeActions store={store} state={state} />
    <ResourceLocationActions resource={ref} location="" />
  </>} />;
}

function DirectoryTreeBody() {
  const { store, state } = useDirectoryTree();
  return <FileTreeBody store={store} state={state} rowMenu />;
}

export default {
  prepare: prepareCodeView,
  resources: [{ kind: Directory.kind, label: filesystemMessages.directory, icon: <Folder className="size-4" />, card: appearance, referenceTargets: fileReferenceProvider(SearchDirectoryReferences),
    open: (location, context) => openDirectoryFile(directoryFileLocation(location), context),
    async locationFiles(location, { resource, calls }) {
      const { path, directory, filename } = await calls.invoke(ResolveDirectoryLocation, { path: location }, { object: resource });
      return { hostPath: { path, directory }, ...(filename ? { file: { filename, ref: { source: resource, locator: { path: location } } } } : {}) };
    },
  }],
  cards: [cardRenderer(DirectoryView, {
    ...appearance,
    Body: DirectoryTreeBody,
    Header: DirectoryTreeHeader,
  })],
  tools: [
    inspectPathRenderer,
    toolRenderer(DirectoryMetadata, { label: filesystemMessages.toolDirectoryMetadata, icon: <Info /> }),
    toolRenderer(DirectorySave, { label: mediaMessages.save, icon: <FileDown /> }),
    ...searchToolRenderers,
    execToolRenderer,
    toolRenderer(DirectoryRead, {
      label: textMessages.toolTextRead, icon: <FileText className="size-3.5" />,
      ...textReadViews,
    }),
    toolRenderer(DirectoryEdit, {
      label: textMessages.toolTextEdit, icon: <FilePenLine className="size-3.5" />,
      ...textEditViews,
    }),
    toolRenderer(DirectoryReplace, {
      label: textMessages.toolTextReplace, icon: <Replace className="size-3.5" />,
      ...textReplaceViews,
    }),
    toolRenderer(DirectoryWrite, {
      label: textMessages.toolTextWrite, icon: <FilePlus2 className="size-3.5" />,
      ...textWriteViews,
    }),
    toolRenderer(DirectoryDelete, {
      label: filesystemMessages.toolDirectoryDelete, icon: <Trash2 className="size-3.5" />,
      ...deleteViews,
    }),
    toolRenderer(DirectoryMove, {
      label: filesystemMessages.toolDirectoryMove, icon: <FileSymlink className="size-3.5" />,
      ...moveViews,
    }),
    toolRenderer(DirectoryCopy, {
      label: filesystemMessages.toolDirectoryCopy, icon: <Copy className="size-3.5" />,
      ...copyViews,
    }),
    toolRenderer(DirectorySee, {
      label: filesystemMessages.toolDirectorySee, icon: <Eye className="size-3.5" />,
      input: { headerRenderer: SeeHeader }, execution: { headerRenderer: SeeHeader }, result: seeView,
    }),
    toolRenderer(DirectoryList, {
      label: filesystemMessages.toolDirectoryList,
      icon: <ListTree className="size-3.5" />,
      ...listViews,
    }),
  ],
  creations: [creationEntry(CreateDirectory, { id: "asterism.builtin/directory.local", label: filesystemMessages.directoryLabel, icon: <Folder className="size-4" />, group: "resources", InputView: DirectoryInput,
    triggers: { menu: {}, drop: { accepts: { files: { directories: true } }, toInput: item => item.kind === "file" && item.directory && item.path ? { path: item.path } : null } } })],
} satisfies RendererModule;
