import { useRef, useState, type ReactNode } from "react";
import { ChevronRight, FileDiff, FilePen, FilePlus2, FileSymlink, FileX2, LocateFixed } from "lucide-react";
import { useI18n, useRendererResourceNavigation, useRendererResources } from "@asterism-app/sdk/renderer";
import { formatCount } from "@asterism-app/ui/format-count";
import { TooltipHint, textClipped } from "@asterism-app/ui/tooltip-hint";
import { Popover, PopoverContent, PopoverTrigger } from "@asterism-app/ui/ui/popover";
import { ScrollArea } from "@asterism-app/ui/ui/scroll-area";
import { cn } from "@asterism-app/ui/utils";
import { turnMetricMessages as messages } from "../../messages/turn-metrics";
import { diffStatBlocks, diffStatSize } from "./diff-stat";
import type { TurnChanges, TurnFileChange, TurnResourceChanges } from "./turn-changes";

type Status = "created" | "deleted" | "moved" | "modified";
const statusOf = ({ before, after }: TurnFileChange): Status => before === null ? "created" : after === null ? "deleted"
  : before.location !== after.location ? "moved" : "modified";
const statusIcons: Record<Status, ReactNode> = {
  created: <FilePlus2 className="text-success" />, deleted: <FileX2 className="text-destructive" />,
  moved: <FileSymlink className="text-muted-foreground" />, modified: <FilePen className="text-muted-foreground" />,
};
const statusLabels = { created: messages.changeCreated, deleted: messages.changeDeleted, moved: messages.changeMoved, modified: messages.changeModified };

/** The empty location names the resource itself; any other location splits into its last segment and the directory before it. */
function splitLocation(location: string): { name: string; directory: string } {
  const slash = location.lastIndexOf("/");
  return slash < 0 ? { name: location, directory: "" } : { name: location.slice(slash + 1), directory: location.slice(0, slash) };
}

function LineCounts({ added, removed, className }: { added: number; removed: number; className?: string }) {
  return <span className={cn("inline-flex shrink-0 gap-1 tabular-nums", className)}>
    <span className="text-success">+{formatCount(added)}</span><span className="text-destructive">−{formatCount(removed)}</span>
  </span>;
}

/** Proportions of added and removed lines; the counts beside it carry the values, so it stays out of the accessible text. */
function DiffStat({ added, removed }: { added: number; removed: number }) {
  const blocks = diffStatBlocks(added, removed);
  return <span aria-hidden className="flex shrink-0 gap-px">
    {Array.from({ length: diffStatSize }, (_, index) => <span key={index} className={cn("size-1.5 rounded-[1px]",
      index < blocks.added ? "bg-success" : index < blocks.added + blocks.removed ? "bg-destructive" : "bg-muted-foreground/20")} />)}
  </span>;
}

/** Footer entry for the turn's recorded changes; the popover lists them and each row opens the current item through its resource. */
export function TurnChangesButton({ changes }: { changes: TurnChanges }) {
  const i18n = useI18n();
  const navigation = useRendererResourceNavigation();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const title = i18n.text(messages.changes);
  const count = i18n.formatMessage(messages.changeFiles, { count: changes.files });
  const summary = i18n.formatMessage(messages.changeSummary, { title, count, added: formatCount(changes.added), removed: formatCount(changes.removed),
    partial: changes.partial ? i18n.text(messages.changePartial) : "" }).trim();
  const lines = changes.added > 0 || changes.removed > 0 || !changes.partial;
  const openItem = (group: TurnResourceChanges, location: string) => {
    setOpen(false);
    // The popover leaves with the click, so the footer entry is the island's origin.
    void navigation.open(group.resource.ref, location, { origin: trigger.current });
  };
  return <Popover open={open} onOpenChange={setOpen}>
    <TooltipHint content={summary}>
      <PopoverTrigger asChild>
        <button ref={trigger} type="button" aria-label={summary}
          className="type-caption inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-1.5 tabular-nums outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-accent data-[state=open]:text-accent-foreground [&>svg]:size-3.5">
          <FileDiff aria-hidden />
          <span>{formatCount(changes.files)}</span>
          {lines && <LineCounts added={changes.added} removed={changes.removed} />}
        </button>
      </PopoverTrigger>
    </TooltipHint>
    <PopoverContent motionPreset="command" side="top" align="start" sideOffset={6} collisionPadding={8} aria-label={title}
      className="nodrag nopan nokey flex w-96 max-w-(--radix-popover-content-available-width) flex-col overflow-hidden p-0">
      <div className="shrink-0 border-b px-3 py-2.5">
        <div className="flex items-baseline gap-2">
          <h4 className="min-w-0 flex-1 truncate text-sm font-medium">{title}</h4>
          <span className="type-caption shrink-0">{count}</span>
          {lines && <LineCounts added={changes.added} removed={changes.removed} className="text-xs" />}
        </div>
        {changes.partial && <p className="type-caption">{i18n.text(messages.changePartial)}</p>}
      </div>
      <ScrollArea className="min-h-0" viewportClassName="max-h-[min(24rem,calc(var(--radix-popover-content-available-height)-4rem))] overscroll-contain">
        <div className="flex flex-col gap-1 p-1">
          {changes.groups.map(group => <ChangeGroup key={JSON.stringify([group.resource.ref.sessionId, group.resource.ref.id])}
            group={group} onOpen={location => openItem(group, location)} />)}
        </div>
      </ScrollArea>
    </PopoverContent>
  </Popover>;
}

/** A resource changed only as a whole needs no heading: its single row names it. */
function ChangeGroup({ group, onOpen }: { group: TurnResourceChanges; onOpen(location: string): void }) {
  const resources = useRendererResources();
  const icon = resources.get(group.resource.ref.kind).icon;
  const whole = group.files.length === 1 && (group.files[0]!.after ?? group.files[0]!.before)!.location === "";
  return <section className="flex flex-col">
    {!whole && <h5 className="type-label flex min-w-0 items-center gap-1.5 px-2 pt-1.5 pb-1 [&_svg]:size-3.5 [&_svg]:shrink-0">
      {icon}<span className="truncate">{group.resource.title}</span>
    </h5>}
    {group.files.map((file, index) => <ChangeRow key={index} group={group} file={file} icon={icon} onOpen={onOpen} />)}
  </section>;
}

function ChangeRow({ group, file, icon, onOpen }: { group: TurnResourceChanges; file: TurnFileChange; icon: ReactNode; onOpen(location: string): void }) {
  const i18n = useI18n();
  const status = statusOf(file);
  const location = (file.after ?? file.before)!.location;
  const root = location === "";
  const { name, directory } = root ? { name: group.resource.title, directory: "" } : splitLocation(location);
  const detail = status === "moved" ? i18n.formatMessage(messages.changeMovedFrom, { path: file.before!.location || group.resource.title }) : directory;
  const fullLabel = [name, detail].filter(Boolean).join(" · ");
  const content = <>
    <span className="flex shrink-0 [&_svg]:size-3.5" aria-hidden>{root ? icon : statusIcons[status]}</span>
    <span className="sr-only">{i18n.text(statusLabels[status])}</span>
    <span className="flex min-w-0 flex-1 items-baseline gap-1.5" translate="no">
      <span className="shrink truncate">{name}</span>
      {detail && <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{detail}</span>}
    </span>
    {file.net ? (file.net.added > 0 || file.net.removed > 0) && <><LineCounts added={file.net.added} removed={file.net.removed} className="text-xs" /><DiffStat added={file.net.added} removed={file.net.removed} /></>
      : <span className="type-caption shrink-0">{i18n.formatMessage(messages.changeSteps, { count: file.steps.length })}</span>}
  </>;
  const row = "flex w-full min-w-0 items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm";
  // A deleted item has no current location to open.
  if (!file.after) return <div className={row}>{content}<span aria-hidden className="size-3.5 shrink-0" /></div>;
  return <TooltipHint content={fullLabel} showWhen={textClipped}>
    <button type="button" className={cn(row, "group/change outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground")}
      onClick={() => onOpen(file.after!.location)}>
      {content}
      {root ? <LocateFixed aria-hidden className="size-3.5 shrink-0 text-muted-foreground group-hover/change:text-foreground" />
        : <ChevronRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground group-hover/change:text-foreground" />}
    </button>
  </TooltipHint>;
}
