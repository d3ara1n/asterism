import { TooltipHint, ToolHeader, ToolScrollArea, useToolResourceSubject, Button, cn } from "@asterism-app/sdk/ui";
import { useI18n, useRendererResource, useRendererResourceNavigation, useRendererViewState, type ToolRenderProps } from "@asterism-app/sdk/renderer";
import type { z } from "zod";
import { File, FileQuestion, Folder } from "lucide-react";
import { filesystemMessages } from "../messages/filesystem";
import { inputText } from "../shared/tool-preview";
import { TOOL_BODY_LINE_LIMIT } from "../shared/tool-body";
import { DirectoryList } from "./contract";
import { entryPath, sortEntries } from "./list-entries";
import shared from "../shared/shared.module.css";
import styles from "./filesystem.module.css";

type ListProps = ToolRenderProps<z.infer<typeof DirectoryList.schema>>;
type Entry = z.infer<typeof DirectoryList.schema>["entries"][number];

function ListHeader({ target, invocation, result }: ListProps) {
  const i18n = useI18n();
  const path = inputText(target, "path");
  return <ToolHeader label={i18n.formatMessage(filesystemMessages.toolDirectoryList)}
    subject={useToolResourceSubject(invocation.resource)}
    summary={path && path !== "." && <TooltipHint content={path}><span className={shared.mono}>{path}</span></TooltipHint>}
    meta={result?.data && i18n.formatMessage(filesystemMessages.toolEntryCount, { count: result.data.entries.length, truncated: result.data.truncated })} />;
}

const entryIcons = { directory: Folder, file: File, other: FileQuestion } as const;

/** Files open in the listing resource's own file surface; directories and special entries are labels only. */
function EntryRow({ entry, path, resource }: { entry: Entry; path: string; resource: ListProps["invocation"]["resource"] }) {
  const object = useRendererResource();
  const navigation = useRendererResourceNavigation();
  const Icon = entryIcons[entry.type];
  const content = <>
    <Icon size={14} className={cn(shared.iconSm, entry.type === "directory" ? shared.primaryText : shared.muted)} />
    <span className={cn(shared.truncate, entry.name.startsWith(".") && shared.muted)}>{entry.name}</span>
  </>;
  if (entry.type !== "file" || !resource) return <TooltipHint content={path}><span className={cn(styles.entryRow, styles.entryRowStatic)}>{content}</span></TooltipHint>;
  return <TooltipHint content={path}><Button variant="ghost" size="xs" className={styles.entryRow}
    onMouseDown={event => { if (event.button === 1) event.preventDefault(); }}
    onAuxClick={event => {
      if (event.button !== 1) return;
      event.preventDefault();
      void navigation.open({ sessionId: object.ref.sessionId, id: resource.id }, path, { origin: event.currentTarget, focus: false });
    }}
    onClick={event => {
      const focus = !(event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey);
      void navigation.open({ sessionId: object.ref.sessionId, id: resource.id }, path, { origin: event.currentTarget, focus });
    }}>
    {content}
  </Button></TooltipHint>;
}

function ListBody({ result, invocation }: ListProps) {
  return result?.data ? <DirectoryListing data={result.data} resource={invocation.resource} /> : null;
}

/** Shared one-level listing; only a resource-backed listing provides file navigation. */
export function DirectoryListing({ data, resource }: { data: z.infer<typeof DirectoryList.schema>; resource?: ListProps["invocation"]["resource"] }) {
  const i18n = useI18n();
  const [expanded, setExpanded] = useRendererViewState("asterism.builtin/list-all", false);
  if (!data.entries.length) return <p className="type-caption">{i18n.formatMessage(filesystemMessages.toolDirectoryEmpty)}</p>;
  const entries = sortEntries(data.entries);
  const shown = expanded ? entries : entries.slice(0, TOOL_BODY_LINE_LIMIT);
  return <div className={shared.stackSm}>
    <ToolScrollArea className={shared.toolScrollTall}><ul className={styles.listGrid}>
      {shown.map(entry => <li key={entry.name} className={shared.minW0}>
        <EntryRow entry={entry} path={resource ? entryPath(data.path, entry.name) : entry.name} resource={resource} />
      </li>)}
    </ul></ToolScrollArea>
    {shown.length < entries.length && <Button variant="ghost" size="xs" className={styles.listShowMore} onClick={() => setExpanded(true)}>
      {i18n.formatMessage(filesystemMessages.toolDirectoryShowMore, { count: entries.length - shown.length })}
    </Button>}
    {data.truncated && <p className={cn("type-caption", shared.muted)}>{i18n.formatMessage(filesystemMessages.toolDirectoryTruncated)}</p>}
  </div>;
}
const listView = { headerRenderer: ListHeader, bodyRenderer: ListBody };
export const listViews = { input: { headerRenderer: ListHeader }, execution: listView, result: listView };
