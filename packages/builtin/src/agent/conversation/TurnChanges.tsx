import type { ReactNode } from "react";
import { FileDiff, FilePen, FilePlus2, FileSymlink, FileX2 } from "lucide-react";
import { useI18n, useRendererResources } from "@asterism-app/sdk/renderer";
import { formatCount, cn } from "@asterism-app/sdk/ui";
import { turnMetricMessages as messages } from "../../messages/turn-metrics";
import { TurnReportPopover, TurnReportRow } from "./TurnReportPopover";
import { diffStatBlocks, diffStatSize } from "./diff-stat";
import type { TurnChanges, TurnFileChange, TurnResourceChanges } from "./turn-changes";
import shared from "../../shared/shared.module.css";
import styles from "./blocks.module.css";

type Status = "created" | "deleted" | "moved" | "modified";
const statusOf = ({ before, after }: TurnFileChange): Status => before === null ? "created" : after === null ? "deleted"
  : before.location !== after.location ? "moved" : "modified";
const statusIcons: Record<Status, ReactNode> = {
  created: <FilePlus2 className={shared.success} />, deleted: <FileX2 className={shared.destructive} />,
  moved: <FileSymlink className={shared.muted} />, modified: <FilePen className={shared.muted} />,
};
const statusLabels = { created: messages.changeCreated, deleted: messages.changeDeleted, moved: messages.changeMoved, modified: messages.changeModified };

/** The empty location names the resource itself; any other location splits into its last segment and the directory before it. */
function splitLocation(location: string): { name: string; directory: string } {
  const slash = location.lastIndexOf("/");
  return slash < 0 ? { name: location, directory: "" } : { name: location.slice(slash + 1), directory: location.slice(0, slash) };
}

function LineCounts({ added, removed, compact = false }: { added: number; removed: number; compact?: boolean }) {
  return <span className={cn(styles.lineCounts, shared.tabular, compact && styles.lineCountsCompact)}>
    <span className={shared.success}>+{formatCount(added)}</span><span className={shared.destructive}>−{formatCount(removed)}</span>
  </span>;
}

/** Proportions of added and removed lines; the counts beside it carry the values, so it stays out of the accessible text. */
function DiffStat({ added, removed }: { added: number; removed: number }) {
  const blocks = diffStatBlocks(added, removed);
  return <span aria-hidden className={styles.diffStat}>
    {Array.from({ length: diffStatSize }, (_, index) => <span key={index} className={cn(styles.diffStatBlock,
      index < blocks.added ? styles.diffStatAdded : index < blocks.added + blocks.removed ? styles.diffStatRemoved : undefined)} />)}
  </span>;
}

/** Footer entry for the turn's recorded changes; the popover lists them and each row opens the current item through its resource. */
export function TurnChangesButton({ changes }: { changes: TurnChanges }) {
  const i18n = useI18n();
  const title = i18n.text(messages.changes);
  const count = i18n.formatMessage(messages.changeFiles, { count: changes.files });
  const notice = changes.partial ? i18n.text(messages.changePartial) : undefined;
  const summary = i18n.formatMessage(messages.changeSummary, { title, count, added: formatCount(changes.added), removed: formatCount(changes.removed),
    partial: notice ?? "" }).trim();
  const lines = changes.added > 0 || changes.removed > 0 || !changes.partial;
  return <TurnReportPopover title={title} count={count} total={changes.files} summary={summary} icon={<FileDiff aria-hidden />}
    triggerDetail={lines && <LineCounts added={changes.added} removed={changes.removed} />}
    headerDetail={lines && <LineCounts added={changes.added} removed={changes.removed} compact />} notice={notice}>
    {openItem => changes.groups.map(group => <ChangeGroup key={JSON.stringify([group.resource.ref.sessionId, group.resource.ref.id])}
      group={group} onOpen={(location, options) => openItem(group.resource.ref, location, options)} />)}
  </TurnReportPopover>;
}

/** A resource changed only as a whole needs no heading: its single row names it. */
function ChangeGroup({ group, onOpen }: { group: TurnResourceChanges; onOpen(location: string, options?: { focus?: boolean }): void }) {
  const resources = useRendererResources();
  const icon = resources.get(group.resource.ref.kind).icon;
  const whole = group.files.length === 1 && (group.files[0]!.after ?? group.files[0]!.before)!.location === "";
  return <section className={styles.changeGroup}>
    {!whole && <h5 className={cn("type-label", styles.changeGroupHeading)}>
      {icon}<span className={shared.truncate}>{group.resource.title}</span>
    </h5>}
    {group.files.map((file, index) => <ChangeRow key={index} group={group} file={file} icon={icon} onOpen={onOpen} />)}
  </section>;
}

function ChangeRow({ group, file, icon, onOpen }: { group: TurnResourceChanges; file: TurnFileChange; icon: ReactNode; onOpen(location: string, options?: { focus?: boolean }): void }) {
  const i18n = useI18n();
  const status = statusOf(file);
  const location = (file.after ?? file.before)!.location;
  const root = location === "";
  const { name, directory } = root ? { name: group.resource.title, directory: "" } : splitLocation(location);
  const detail = status === "moved" ? i18n.formatMessage(messages.changeMovedFrom, { path: file.before!.location || group.resource.title }) : directory;
  const trailing = file.net ? (file.net.added > 0 || file.net.removed > 0) &&
    <><LineCounts added={file.net.added} removed={file.net.removed} compact /><DiffStat added={file.net.added} removed={file.net.removed} /></>
    : <span className={cn("type-caption", shared.shrink)}>{i18n.formatMessage(messages.changeSteps, { count: file.steps.length })}</span>;
  // A deleted item has no current location to open.
  return <TurnReportRow icon={root ? icon : statusIcons[status]} iconLabel={i18n.text(statusLabels[status])}
    title={name} detail={detail} trailing={trailing} location={location} onOpen={file.after ? options => onOpen(location, options) : undefined} />;
}
