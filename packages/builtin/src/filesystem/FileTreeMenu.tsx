import { createPortal } from "react-dom";
import { FilePlus2, FolderPlus, GitCompare, Link2, Minus, Pencil, Plus, Trash2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import type { ContextMenuItem, ContextMenuOpenContext } from "@pierre/trees";
import { useI18n, useRendererObject, type RendererResourceLocationAction } from "@asterism-app/sdk/renderer";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { useResourceLocationActions } from "@asterism-app/ui/resource-location-actions";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@asterism-app/ui/ui/dropdown-menu";
import { Spinner } from "@asterism-app/ui/ui/spinner";
import { editorMessages } from "../messages/editor";
import { filesystemMessages } from "../messages/filesystem";
import { formatDirectoryReference } from "./line-fragment";

export interface FileTreeGitMenuActions {
  readonly disabled?: boolean;
  readonly canStage?: boolean;
  readonly canUnstage?: boolean;
  readonly canDiscard?: boolean;
  onStage?(): void;
  onUnstage?(): void;
  onDiscard?(): void;
}

/** The tree owns triggering, dismissal on scroll, and focus restoration across virtualized rows. */
export function FileTreeMenu({ item, context, directory, deleted, openDiff, onRename, onNewFile, onNewFolder, onDelete, gitActions }: {
  item: ContextMenuItem;
  context: ContextMenuOpenContext;
  directory: boolean;
  deleted: boolean;
  openDiff?: (origin?: HTMLElement) => void;
  onRename?: () => void;
  onNewFile?: () => void;
  onNewFolder?: () => void;
  onDelete?: () => void;
  gitActions?: FileTreeGitMenuActions;
}) {
  const i18n = useI18n();
  const { ref } = useRendererObject();
  const { actions, loading, error, run } = useResourceLocationActions(ref, item.path, !deleted);
  const locationActions = deleted ? [] : actions.filter(action => !directory || action.id !== "open");
  const menuActions: readonly RendererResourceLocationAction[] = [
    ...(openDiff ? [{ id: "open-diff", label: filesystemMessages.diffOpen, icon: <GitCompare />, run: (options?: { origin?: HTMLElement | null }) => openDiff(options?.origin ?? undefined) }] : []),
    ...locationActions,
    ...(!deleted ? [{
      id: "copy-reference",
      label: editorMessages.copyReference,
      icon: <Link2 />,
      run: async () => {
        try {
          await navigator.clipboard.writeText(formatDirectoryReference(ref.id, item.path));
          toast.success(i18n.text(editorMessages.referenceCopied));
        } catch {
          toast.error(i18n.text(editorMessages.referenceCopyFailed));
        }
      },
    }] : []),
    ...(onNewFile && !deleted ? [{ id: "new-file", label: filesystemMessages.newFile, icon: <FilePlus2 />, run: () => { onNewFile(); } }] : []),
    ...(onNewFolder && !deleted ? [{ id: "new-folder", label: filesystemMessages.newFolder, icon: <FolderPlus />, run: () => { onNewFolder(); } }] : []),
    ...(onRename && !deleted ? [{ id: "rename", label: filesystemMessages.rename, icon: <Pencil />, run: () => { requestAnimationFrame(onRename); } }] : []),
  ];
  const hasGitActions = !!(gitActions?.canStage || gitActions?.canUnstage || gitActions?.canDiscard);
  const hasDelete = Boolean(onDelete && !deleted);
  const { anchorElement, anchorRect } = context;

  return <DropdownMenu open modal={false} onOpenChange={open => { if (!open) context.close(); }}>
    {/* Use the tree's viewport coordinates outside the transformed workbench canvas. */}
    {createPortal(<DropdownMenuTrigger asChild>
      <span aria-hidden className="pointer-events-none fixed" style={{ left: anchorRect.left, top: anchorRect.top, width: anchorRect.width, height: anchorRect.height }} />
    </DropdownMenuTrigger>, anchorElement.ownerDocument.body)}
    <DropdownMenuContent align="start" data-file-tree-context-menu-root="true"
      aria-label={item.name} aria-labelledby={undefined} onCloseAutoFocus={event => event.preventDefault()}>
      <DropdownMenuGroup>
        {menuActions.map(action => <DropdownMenuItem key={action.id} onSelect={event => {
          event.preventDefault();
          const root = anchorElement.getRootNode();
          const origin = root instanceof ShadowRoot
            ? root.querySelector<HTMLElement>(`[data-item-path="${CSS.escape(item.path)}"]:not([data-item-parked="true"])`)
            : null;
          context.close();
          void run(action, origin);
        }}>{action.icon}{i18n.text(action.label)}</DropdownMenuItem>)}
        {!deleted && (loading ? <DropdownMenuItem disabled><Spinner />{i18n.text(commonMessages.loading)}</DropdownMenuItem>
          : error ? <DropdownMenuItem disabled>{i18n.text(error)}</DropdownMenuItem> : null)}
        {!menuActions.length && !hasGitActions && !hasDelete && (deleted || (!loading && !error)) && <DropdownMenuItem disabled>{i18n.text(commonMessages.noLocationActions)}</DropdownMenuItem>}
      </DropdownMenuGroup>
      {hasGitActions && <>
        {menuActions.length > 0 && <DropdownMenuSeparator />}
        <DropdownMenuGroup>
          {gitActions?.canStage && gitActions.onStage && <DropdownMenuItem disabled={gitActions.disabled} onSelect={event => {
            event.preventDefault(); context.close(); gitActions.onStage!();
          }}><Plus />{i18n.text(filesystemMessages.gitStage)}</DropdownMenuItem>}
          {gitActions?.canUnstage && gitActions.onUnstage && <DropdownMenuItem disabled={gitActions.disabled} onSelect={event => {
            event.preventDefault(); context.close(); gitActions.onUnstage!();
          }}><Minus />{i18n.text(filesystemMessages.gitUnstage)}</DropdownMenuItem>}
          {gitActions?.canDiscard && gitActions.onDiscard && <DropdownMenuItem variant="destructive" disabled={gitActions.disabled} onSelect={event => {
            event.preventDefault(); context.close(); gitActions.onDiscard!();
          }}><Undo2 />{i18n.text(filesystemMessages.gitDiscard)}</DropdownMenuItem>}
        </DropdownMenuGroup>
      </>}
      {hasDelete && <>
        {(menuActions.length > 0 || hasGitActions) && <DropdownMenuSeparator />}
        <DropdownMenuGroup>
          <DropdownMenuItem variant="destructive" onSelect={event => {
            event.preventDefault(); context.close(); onDelete!();
          }}><Trash2 />{i18n.text(filesystemMessages.deleteEntry)}</DropdownMenuItem>
        </DropdownMenuGroup>
      </>}
    </DropdownMenuContent>
  </DropdownMenu>;
}
