import { useRef, useState } from "react";
import { ChevronRight, ExternalLink, FileDiff } from "lucide-react";
import { toast } from "sonner";
import { Diff, IslandPanel, useI18n, useRendererIsland, useRendererObject } from "@asterism-app/sdk/renderer";
import { failureDisplay } from "@asterism-app/ui/error-display";
import { formatCount } from "@asterism-app/ui/format-count";
import { useResourceLocationActions } from "@asterism-app/ui/resource-location-actions";
import { Button } from "@asterism-app/ui/ui/button";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@asterism-app/ui/ui/hover-card";
import { Popover, PopoverContent, PopoverTrigger } from "@asterism-app/ui/ui/popover";
import { turnMetricMessages as messages } from "../../messages/turn-metrics";
import type { TurnChanges, TurnFileChange, TurnResourceChanges } from "./turn-changes";

const locationLabel = (group: TurnResourceChanges, location: string) => location === "." ? group.resource.title : location;
function fileLabel(group: TurnResourceChanges, file: TurnFileChange) {
  const from = file.before?.location, to = file.after?.location;
  return from && to && from !== to ? `${locationLabel(group, from)} → ${locationLabel(group, to)}`
    : locationLabel(group, (to ?? from)!);
}

function LineCounts({ added, removed }: { added: number; removed: number }) {
  return <span className="inline-flex shrink-0 gap-1 tabular-nums">
    <span className="text-success">+{formatCount(added)}</span><span className="text-destructive">−{formatCount(removed)}</span>
  </span>;
}

export function TurnChangesButton({ inputId, changes }: { inputId: string; changes: TurnChanges }) {
  const i18n = useI18n(), island = useRendererIsland(), { ref } = useRendererObject();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const title = i18n.text(messages.changes);
  const count = i18n.formatMessage(messages.changeFiles, { count: changes.files });
  const openDiff = (group: TurnResourceChanges, file: TurnFileChange, index: number) => {
    setOpen(false);
    void island.open({
      key: JSON.stringify(["turn-change", ref.sessionId, ref.id, inputId, group.resource.ref, index]),
      label: fileLabel(group, file), origin: trigger.current ?? undefined, size: "content",
      render: () => <HistoricalDiff group={group} file={file} />,
    }).catch(error => toast.error(i18n.text(failureDisplay(error, messages.changeOpenFailed))));
  };
  return <Popover open={open} onOpenChange={setOpen}>
    <HoverCard openDelay={300} closeDelay={100}>
      <HoverCardTrigger asChild>
        <PopoverTrigger asChild>
          <Button ref={trigger} variant="ghost" size="xs" className="h-7 gap-1.5 px-1.5 tabular-nums"
            aria-label={i18n.formatMessage(messages.changeSummary, { title, count, added: changes.added, removed: changes.removed,
              partial: changes.partial ? i18n.text(messages.changePartial) : "" })}>
            <FileDiff aria-hidden />
            {changes.partial && changes.added === 0 && changes.removed === 0 ? <span>{changes.files}</span> : <LineCounts {...changes} />}
            {changes.partial && <span aria-hidden className="text-muted-foreground">…</span>}
          </Button>
        </PopoverTrigger>
      </HoverCardTrigger>
      {open ? null : <HoverCardContent side="top" align="start"
        className="nodrag nopan w-80 max-w-[calc(100vw-1rem)] max-h-(--radix-hover-card-content-available-height) space-y-2 overflow-y-auto">
        <ChangeList changes={changes} />
      </HoverCardContent>}
    </HoverCard>
    <PopoverContent side="top" align="start" aria-label={title}
      className="nodrag nopan nokey w-96 max-w-[calc(100vw-1rem)] max-h-(--radix-popover-content-available-height) space-y-2 overflow-y-auto">
      <ChangeList changes={changes} openDiff={openDiff} />
    </PopoverContent>
  </Popover>;
}

function ChangeList({ changes, openDiff }: { changes: TurnChanges; openDiff?: (group: TurnResourceChanges, file: TurnFileChange, index: number) => void }) {
  const i18n = useI18n();
  return <>
    <div className="flex items-baseline justify-between gap-2">
      <h4 className="type-label">{i18n.text(messages.changes)}</h4>
      <span className="type-caption text-muted-foreground">{i18n.formatMessage(messages.changeFiles, { count: changes.files })}</span>
    </div>
    {changes.partial && <p className="type-caption text-muted-foreground">{i18n.text(messages.changePartial)}</p>}
    {changes.groups.map(group => {
      const { ref, title } = group.resource;
      return <div key={JSON.stringify([ref.sessionId, ref.kind, ref.id])}>
        <p className="type-caption truncate text-muted-foreground" title={title}>{title}</p>
        <ul>
          {group.files.map((file, index) => {
            const label = fileLabel(group, file);
            const row = <>
              <span className="min-w-0 flex-1 truncate text-left" title={label}>{label}</span>
              {file.net ? <LineCounts {...file.net} /> : <span className="shrink-0 text-muted-foreground">—</span>}
              {openDiff && <ChevronRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />}
            </>;
            return <li key={index}>{openDiff ?
              <Button variant="ghost" size="xs" className="flex w-full gap-2 px-1" onClick={() => openDiff(group, file, index)}>{row}</Button>
              : <span className="type-caption flex items-center gap-2 py-0.5">{row}</span>}</li>;
          })}
        </ul>
      </div>;
    })}
  </>;
}

function HistoricalDiff({ group, file }: { group: TurnResourceChanges; file: TurnFileChange }) {
  const i18n = useI18n();
  return <IslandPanel title={fileLabel(group, file)} description={i18n.formatMessage(messages.changeHistory, { resource: group.resource.title })}
    action={file.after && <OpenCurrent resource={group.resource.ref} location={file.after.location} />}>
    {file.net ? file.net.text ? <Diff diff={file.net.text} highlightChanges="word" />
      : <p className="type-caption text-muted-foreground">{i18n.text(file.before === null ? messages.changeCreated
        : file.after === null ? messages.changeDeleted : messages.changeMoved)}</p>
      : <>
        <p className="type-caption text-muted-foreground">{i18n.text(messages.changeUnmerged)}</p>
        {file.steps.map((patch, index) => <section key={index} className="min-w-0 space-y-1">
          {file.steps.length > 1 && <h4 className="type-label">{i18n.formatMessage(messages.changeStep, { number: index + 1 })}</h4>}
          {patch.format === "unified" && patch.text ? <Diff diff={patch.text} highlightChanges="word" />
            : <p className="type-caption text-muted-foreground">{i18n.text(messages.changeNoPatch)}</p>}
        </section>)}
      </>}
  </IslandPanel>;
}

function OpenCurrent({ resource, location }: { resource: TurnResourceChanges["resource"]["ref"]; location: string }) {
  const i18n = useI18n();
  const { actions, pending, run } = useResourceLocationActions(resource, location);
  const open = actions.find(action => action.id === "open");
  return open ? <IconButton label={i18n.text(messages.changeOpenCurrent)} disabled={pending !== null}
    onClick={event => { void run(open, event.currentTarget).catch(error => toast.error(i18n.text(failureDisplay(error, messages.changeOpenFailed)))); }}>
    <ExternalLink />
  </IconButton> : null;
}
