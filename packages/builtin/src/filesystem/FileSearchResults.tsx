import { useEffect, useState, type KeyboardEvent } from "react";
import { FileText } from "lucide-react";
import { setReferenceDrag, useI18n } from "@asterism-app/sdk/renderer";
import { Spinner, cn } from "@asterism-app/sdk/ui";
import type { GitChange, GitChangeStatus } from "./contract";
import { filesystemMessages } from "../messages/filesystem";
import { referenceDragPayload } from "./tree-model";
import shared from "../shared/shared.module.css";
import styles from "./filesystem.module.css";
import gitStyles from "./git.module.css";

const STATUS_BADGE: Record<GitChangeStatus, { label: string; className: string }> = {
  added: { label: "A", className: gitStyles.statusAdded },
  deleted: { label: "D", className: shared.destructive },
  modified: { label: "M", className: shared.warning },
  renamed: { label: "R", className: shared.primaryText },
  untracked: { label: "U", className: gitStyles.statusUntracked },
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
    return <div className={styles.searchLoadingRow} role="status">
      <Spinner className={styles.searchSpinner} />
      <span>{i18n.text(filesystemMessages.directorySearch)}</span>
    </div>;
  }

  return <div className={styles.searchList} tabIndex={0} role="listbox"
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
        className={cn(styles.searchRow, index === clampedIndex && styles.searchRowActive)}>
        <FileText size={14} className={shared.shrinkMuted} aria-hidden />
        <span className={shared.truncate}>{name}</span>
        {dir && <span className={styles.searchFileDir}>{dir}</span>}
        {badge && <span className={cn(styles.searchStatusBadge, badge.className)}>{badge.label}</span>}
      </button>;
    })}
    {limited && <p className={cn("type-caption", styles.searchLimitedNote)}>
      {i18n.formatMessage(filesystemMessages.directorySearchLimited, { count: paths.length })}
    </p>}
    {loading && paths.length > 0 && <div className={styles.searchMoreLoading} role="status">
      <Spinner className={styles.searchSpinnerSmall} />
    </div>}
  </div>;
}
