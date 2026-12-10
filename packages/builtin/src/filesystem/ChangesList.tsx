import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, FileText, Minus, Plus, Undo2 } from "lucide-react";
import { setReferenceDrag, useI18n } from "@asterism-app/sdk/renderer";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { cn } from "@asterism-app/ui/utils";
import type { GitChange, GitChangeStatus } from "./contract";
import type { ChangeFilterMode } from "./changes-tree";
import type { DirectoryDiffScope } from "./diff-hunks";
import { filesystemMessages } from "../messages/filesystem";
import { referenceDragPayload } from "./tree-model";

const STATUS_BADGE: Record<GitChangeStatus, { label: string; className: string }> = {
  added: { label: "A", className: "text-success" },
  deleted: { label: "D", className: "text-destructive" },
  modified: { label: "M", className: "text-warning" },
  renamed: { label: "R", className: "text-primary-text" },
  untracked: { label: "U", className: "text-success" },
};

function splitDisplayPath(path: string): { name: string; dir: string; isDir: boolean } {
  const isDir = path.endsWith("/");
  const bare = isDir ? path.slice(0, -1) : path;
  const slash = bare.lastIndexOf("/");
  if (slash < 0) return { name: isDir ? `${bare}/` : bare, dir: "", isDir };
  return { name: isDir ? `${bare.slice(slash + 1)}/` : bare.slice(slash + 1), dir: bare.slice(0, slash), isDir };
}

function matchesQuery(file: GitChange, query: string): boolean {
  const tokens = query.trim().toLowerCase().split(/\s+/u).filter(Boolean);
  if (!tokens.length) return true;
  const haystack = `${file.path} ${file.oldPath ?? ""}`.toLowerCase();
  return tokens.every(token => haystack.includes(token));
}

interface ChangeRowProps {
  resourceId: string;
  file: GitChange;
  section: "staged" | "unstaged";
  status: GitChangeStatus;
  disabled: boolean;
  onOpenDiff(path: string, scope: DirectoryDiffScope, origin?: HTMLElement, focus?: boolean): void;
  onOpenFile(path: string, origin?: HTMLElement, focus?: boolean): void;
  onStage(paths: string[]): void;
  onUnstage(paths: string[]): void;
  onDiscard(paths: string[], label: string): void;
}

function ChangeRow({ resourceId, file, section, status, disabled, onOpenDiff, onOpenFile, onStage, onUnstage, onDiscard }: ChangeRowProps) {
  const i18n = useI18n();
  const { name, dir, isDir } = splitDisplayPath(file.path);
  const badge = STATUS_BADGE[status];
  const deleted = status === "deleted";
  const scope: DirectoryDiffScope = section === "staged" ? "staged" : "unstaged";

  return <div className="group relative flex h-7 items-center rounded-[calc(var(--radius)-2px)] pr-1 hover:bg-accent focus-within:bg-accent">
    <button
      type="button"
      draggable={!deleted}
      onDragStart={event => {
        if (deleted) { event.preventDefault(); return; }
        const payload = referenceDragPayload(resourceId, [file.path]);
        if (!payload) { event.preventDefault(); return; }
        event.dataTransfer.clearData();
        setReferenceDrag(event.dataTransfer, payload);
      }}
      onMouseDown={event => { if (event.button === 1 && !isDir) event.preventDefault(); }}
      onAuxClick={event => {
        if (event.button !== 1 || isDir) return;
        event.preventDefault();
        onOpenDiff(file.path, scope, event.currentTarget, false);
      }}
      onClick={event => {
        if (isDir) return;
        const background = event.altKey;
        if (background) event.preventDefault();
        onOpenDiff(file.path, scope, event.currentTarget, !background);
      }}
      className={cn(
        "flex h-full min-w-0 flex-1 items-center gap-1.5 pl-2 pr-1 text-left text-sm outline-none",
        isDir && "cursor-default",
      )}>
      <span className={cn("w-3 shrink-0 text-center font-mono text-[11px] font-semibold", badge.className)} aria-hidden>
        {badge.label}
      </span>
      <span className={cn("shrink-0 truncate", deleted && "line-through text-muted-foreground")}>{name}</span>
      {dir && <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{dir}</span>}
    </button>
    <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
      {!isDir && !deleted && <IconButton size="icon-xs" label={i18n.text(filesystemMessages.openFile)}
        onClick={event => onOpenFile(file.path, event.currentTarget, !event.altKey)}>
        <FileText />
      </IconButton>}
      {section === "unstaged" && <>
        <IconButton size="icon-xs" label={i18n.text(filesystemMessages.gitStage)} disabled={disabled}
          onClick={() => onStage([file.path])}>
          <Plus />
        </IconButton>
        <IconButton size="icon-xs" label={i18n.text(filesystemMessages.gitDiscard)} disabled={disabled}
          className="text-muted-foreground hover:text-destructive"
          onClick={() => onDiscard([file.path], file.path)}>
          <Undo2 />
        </IconButton>
      </>}
      {section === "staged" && <IconButton size="icon-xs" label={i18n.text(filesystemMessages.gitUnstage)} disabled={disabled}
        onClick={() => onUnstage([file.path])}>
        <Minus />
      </IconButton>}
    </div>
  </div>;
}

export function ChangesList({
  resourceId,
  files,
  filter,
  query,
  disabled,
  onOpenDiff,
  onOpenFile,
  onStage,
  onUnstage,
  onDiscard,
}: {
  resourceId: string;
  files: readonly GitChange[];
  filter: ChangeFilterMode;
  query: string;
  disabled: boolean;
  onOpenDiff(path: string, scope: DirectoryDiffScope, origin?: HTMLElement, focus?: boolean): void;
  onOpenFile(path: string, origin?: HTMLElement, focus?: boolean): void;
  onStage(paths?: string[]): void;
  onUnstage(paths?: string[]): void;
  onDiscard(paths: string[], label: string): void;
}) {
  const i18n = useI18n();
  const [stagedCollapsed, setStagedCollapsed] = useState(false);
  const [unstagedCollapsed, setUnstagedCollapsed] = useState(false);

  const { staged, unstaged } = useMemo(() => {
    const matched = files.filter(file => matchesQuery(file, query));
    return {
      staged: filter === "unstaged" ? [] : matched.filter(file => file.staged != null),
      unstaged: filter === "staged" ? [] : matched.filter(file => file.unstaged != null),
    };
  }, [files, filter, query]);

  if (staged.length === 0 && unstaged.length === 0) {
    return <p className="type-caption px-2 py-2 text-muted-foreground">{i18n.text(filesystemMessages.directoryNoMatches)}</p>;
  }

  const showGroupHeaders = filter === "all";

  return <div className="flex h-full flex-col gap-1 overflow-y-auto px-1.5 py-1">
    {staged.length > 0 && <section className="flex flex-col">
      {showGroupHeaders && <div className="group flex h-6 items-center justify-between gap-1 px-1 text-xs text-muted-foreground">
        <button type="button" className="flex min-w-0 flex-1 items-center gap-1 text-left font-medium hover:text-foreground"
          onClick={() => setStagedCollapsed(value => !value)}>
          {stagedCollapsed ? <ChevronRight className="size-3 shrink-0" /> : <ChevronDown className="size-3 shrink-0" />}
          <span className="truncate">{i18n.text(filesystemMessages.changesGroupStaged)}</span>
          <span className="tabular-nums text-muted-foreground">{staged.length}</span>
        </button>
        <IconButton size="icon-xs" label={i18n.text(filesystemMessages.gitUnstageAll)} disabled={disabled}
          className="opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
          onClick={() => onUnstage()}>
          <Minus />
        </IconButton>
      </div>}
      {(!showGroupHeaders || !stagedCollapsed) && staged.map(file => <ChangeRow
        key={`staged:${file.path}`}
        resourceId={resourceId}
        file={file}
        section="staged"
        status={file.staged!}
        disabled={disabled}
        onOpenDiff={onOpenDiff}
        onOpenFile={onOpenFile}
        onStage={paths => onStage(paths)}
        onUnstage={paths => onUnstage(paths)}
        onDiscard={onDiscard}
      />)}
    </section>}
    {unstaged.length > 0 && <section className="flex flex-col">
      {showGroupHeaders && <div className="group flex h-6 items-center justify-between gap-1 px-1 text-xs text-muted-foreground">
        <button type="button" className="flex min-w-0 flex-1 items-center gap-1 text-left font-medium hover:text-foreground"
          onClick={() => setUnstagedCollapsed(value => !value)}>
          {unstagedCollapsed ? <ChevronRight className="size-3 shrink-0" /> : <ChevronDown className="size-3 shrink-0" />}
          <span className="truncate">{i18n.text(filesystemMessages.changesGroupUnstaged)}</span>
          <span className="tabular-nums text-muted-foreground">{unstaged.length}</span>
        </button>
        <IconButton size="icon-xs" label={i18n.text(filesystemMessages.gitStageAll)} disabled={disabled}
          className="opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
          onClick={() => onStage()}>
          <Plus />
        </IconButton>
      </div>}
      {(!showGroupHeaders || !unstagedCollapsed) && unstaged.map(file => <ChangeRow
        key={`unstaged:${file.path}`}
        resourceId={resourceId}
        file={file}
        section="unstaged"
        status={file.unstaged!}
        disabled={disabled}
        onOpenDiff={onOpenDiff}
        onOpenFile={onOpenFile}
        onStage={paths => onStage(paths)}
        onUnstage={paths => onUnstage(paths)}
        onDiscard={onDiscard}
      />)}
    </section>}
  </div>;
}
