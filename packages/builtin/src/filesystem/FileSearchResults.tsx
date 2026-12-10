import { useEffect, useState, type KeyboardEvent } from "react";
import { FileText } from "lucide-react";
import { setReferenceDrag, useI18n } from "@asterism-app/sdk/renderer";
import { Spinner } from "@asterism-app/ui/ui/spinner";
import { cn } from "@asterism-app/ui/utils";
import type { GitChange, GitChangeStatus } from "./contract";
import { filesystemMessages } from "../messages/filesystem";
import { referenceDragPayload } from "./tree-model";

const STATUS_BADGE: Record<GitChangeStatus, { label: string; className: string }> = {
  added: { label: "A", className: "text-success" },
  deleted: { label: "D", className: "text-destructive" },
  modified: { label: "M", className: "text-warning" },
  renamed: { label: "R", className: "text-primary-text" },
  untracked: { label: "U", className: "text-success" },
};

function splitPath(path: string): { name: string; dir: string } {
  const slash = path.lastIndexOf("/");
  if (slash < 0) return { name: path, dir: "" };
  return { name: path.slice(slash + 1), dir: path.slice(0, slash) };
}

export function FileSearchResults({
  resourceId,
  paths,
  loading,
  limited,
  gitFiles,
  onOpen,
}: {
  resourceId: string;
  paths: readonly string[];
  loading: boolean;
  limited: boolean;
  gitFiles?: readonly GitChange[];
  onOpen(path: string, origin?: HTMLElement, focus?: boolean): void;
}) {
  const i18n = useI18n();
  const [activeIndex, setActiveIndex] = useState(0);
  useEffect(() => { setActiveIndex(0); }, [paths]);
  const clampedIndex = paths.length > 0 ? Math.min(activeIndex, paths.length - 1) : 0;
  const gitByPath = gitFiles?.length ? new Map(gitFiles.map(file => [file.path, file.status])) : null;

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!paths.length) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex(prev => (prev + 1) % paths.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex(prev => (prev - 1 + paths.length) % paths.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const target = paths[clampedIndex];
      if (target) onOpen(target, event.currentTarget, !event.altKey);
    }
  };

  if (loading && paths.length === 0) {
    return <div className="flex items-center gap-2 px-3 py-2 text-xs text-muted-foreground" role="status">
      <Spinner className="size-3.5" />
      <span>{i18n.text(filesystemMessages.directorySearch)}</span>
    </div>;
  }

  return <div className="flex h-full flex-col overflow-y-auto px-1.5 py-1 outline-none" tabIndex={0} role="listbox"
    aria-label={i18n.text(filesystemMessages.directorySearch)} onKeyDown={onKeyDown}>
    {paths.map((path, index) => {
      const { name, dir } = splitPath(path);
      const status = gitByPath?.get(path);
      const badge = status ? STATUS_BADGE[status] : null;
      return <button
        key={path}
        type="button"
        role="option"
        aria-selected={index === clampedIndex}
        draggable
        onDragStart={event => {
          const payload = referenceDragPayload(resourceId, [path]);
          if (!payload) { event.preventDefault(); return; }
          event.dataTransfer.clearData();
          setReferenceDrag(event.dataTransfer, payload);
        }}
        onMouseEnter={() => setActiveIndex(index)}
        onMouseDown={event => { if (event.button === 1) event.preventDefault(); }}
        onAuxClick={event => {
          if (event.button !== 1) return;
          event.preventDefault();
          onOpen(path, event.currentTarget, false);
        }}
        onClick={event => {
          const background = event.altKey;
          if (background) event.preventDefault();
          onOpen(path, event.currentTarget, !background);
        }}
        className={cn(
          "group flex h-7 w-full shrink-0 items-center gap-1.5 rounded-[calc(var(--radius)-2px)] px-2 text-left text-sm transition-colors",
          index === clampedIndex ? "bg-accent text-accent-foreground" : "text-card-foreground hover:bg-accent/70",
        )}>
        <FileText className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <span className="min-w-0 truncate">{name}</span>
        {dir && <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{dir}</span>}
        {badge && <span className={cn("ml-auto shrink-0 font-mono text-[11px] font-medium", badge.className)}>{badge.label}</span>}
      </button>;
    })}
    {limited && <p className="type-caption px-2 py-1.5 text-muted-foreground">
      {i18n.formatMessage(filesystemMessages.directorySearchLimited, { count: paths.length })}
    </p>}
    {loading && paths.length > 0 && <div className="flex items-center gap-1.5 px-2 py-1 text-xs text-muted-foreground" role="status">
      <Spinner className="size-3" />
    </div>}
  </div>;
}
