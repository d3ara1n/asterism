import { useCallback, useMemo, useState, type ComponentProps, type ReactNode } from "react";
import { Archive, Check, MessagesSquare, Moon } from "lucide-react";
import type { AppSnapshot } from "@asterism-app/runtime/shared/contracts";
import type { Folder } from "@asterism-app/runtime/shared/folders";
import { ReferenceCard, ReferenceSessionsProvider } from "@asterism-app/ui/reference-chip";
import { Badge } from "@asterism-app/ui/ui/badge";
import { cn } from "@asterism-app/ui/utils";
import { existingFolder } from "../features/folders/context";
import { FolderDot } from "../features/folders/marks";
import { appMessages } from "../messages/app";
import { useI18n } from "../shared/i18n";
import { toast } from "../shared/toast";
import { formatPreviewTime } from "./updated-time";

type WorkspaceSession = AppSnapshot["sessions"][number];
type ArchivedSession = AppSnapshot["archivedSessions"][number];
type ResolvedSession =
  | { lifecycle: "workspace"; session: WorkspaceSession; folder: Folder | null }
  | { lifecycle: "archived"; session: ArchivedSession; folder: Folder | null };

/** Both hover and navigation resolve the workspace ID, never the authored link label. */
function resolveSession(snapshot: AppSnapshot | null, id: string): ResolvedSession | null {
  if (!snapshot) return null;
  const session = snapshot.sessions.find(item => item.id === id);
  if (session) return { lifecycle: "workspace", session, folder: existingFolder(snapshot.folders, session.folder_id) };
  const archived = snapshot.archivedSessions.find(item => item.id === id);
  return archived ? { lifecycle: "archived", session: archived, folder: existingFolder(snapshot.folders, archived.folder_id) } : null;
}

export function SessionReferences({ snapshot, onOpen, children }: {
  snapshot: AppSnapshot | null; onOpen(sessionId: string): Promise<boolean>; children: ReactNode;
}) {
  const i18n = useI18n();
  const list = useCallback(() => {
    const folders = new Map(snapshot?.folders.map(folder => [folder.id, folder.name]));
    return snapshot?.sessions.map(({ id, title, folder_id }) => ({
      id, title, folderName: folder_id ? folders.get(folder_id) ?? null : null,
    })) ?? [];
  }, [snapshot?.sessions, snapshot?.folders]);
  const sessions = useMemo<ComponentProps<typeof ReferenceSessionsProvider>["value"]>(() => ({
    list,
    card: sessionId => <SessionReferenceCard snapshot={snapshot} sessionId={sessionId} />,
    async open(sessionId) {
      const resolved = resolveSession(snapshot, sessionId);
      if (!resolved) toast.error(i18n.text(appMessages.sessionMissing));
      else if (resolved.lifecycle === "archived") toast.info(i18n.text(appMessages.sessionArchived));
      else await onOpen(resolved.session.id);
    },
  }), [list, snapshot, i18n, onOpen]);
  return <ReferenceSessionsProvider value={sessions}>{children}</ReferenceSessionsProvider>;
}

/**
 * Identifies the referenced session from the workspace snapshot alone. Live activity and workbench contents belong to
 * the sidebar preview; this card carries stable facts: user-set completion, sleep (opening wakes the session), folder,
 * and times. An archived session is outside the workspace, so its card shows only its archive record.
 */
function SessionReferenceCard({ snapshot, sessionId }: { snapshot: AppSnapshot | null; sessionId: string }) {
  const resolved = resolveSession(snapshot, sessionId);
  if (!resolved) {
    return <ReferenceCard icon={<MessagesSquare className="text-muted-foreground" />} title={sessionId}
      loading={!snapshot} missing={!!snapshot} />;
  }
  return resolved.lifecycle === "archived"
    ? <ArchivedSessionCard session={resolved.session} folder={resolved.folder} />
    : <WorkspaceSessionCard session={resolved.session} folder={resolved.folder} />;
}

function CardTitle({ icon, title, muted = false, badge }: { icon: ReactNode; title: string; muted?: boolean; badge?: ReactNode }) {
  return <div className="flex min-w-0 items-start gap-2">
    <span className="mt-px flex shrink-0 [&_svg]:size-4" aria-hidden>{icon}</span>
    <p className={cn("line-clamp-2 min-w-0 flex-1 text-sm leading-snug font-medium break-words", muted && "text-muted-foreground")}
      translate="no">{title}</p>
    {badge}
  </div>;
}

function Facts({ children }: { children: ReactNode }) {
  return <dl className="mt-2.5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 type-caption">{children}</dl>;
}

function Fact({ label, mark, children }: { label: string; mark?: ReactNode; children: ReactNode }) {
  return <>
    <dt className="text-muted-foreground">{label}</dt>
    <dd className="flex min-w-0 items-center gap-1.5 tabular-nums">{mark}<span className="truncate">{children}</span></dd>
  </>;
}

/** Hover cards mount when opened, so the clock is read once per showing. */
function useTimeFormatter() {
  const i18n = useI18n();
  const [now] = useState(Date.now);
  return (at: string) => formatPreviewTime(i18n.locale, Date.parse(at), now);
}

function WorkspaceSessionCard({ session, folder }: { session: WorkspaceSession; folder: Folder | null }) {
  const i18n = useI18n();
  const time = useTimeFormatter();
  return <div className="flex min-w-0 flex-col">
    <CardTitle icon={<MessagesSquare className="text-folder-green" />} title={session.title} />
    {(session.completed || session.sleeping) && <div className="mt-1.5 ml-6 flex flex-wrap items-center gap-x-2.5 gap-y-1 type-caption text-muted-foreground">
      {session.completed && <span className="inline-flex items-center gap-1 text-success">
        <Check aria-hidden className="size-3 shrink-0" />{i18n.text(appMessages.completed)}
      </span>}
      {session.sleeping && <span className="inline-flex items-center gap-1">
        <Moon aria-hidden className="size-3 shrink-0" />{i18n.text(appMessages.sleeping)}
      </span>}
    </div>}
    <Facts>
      {folder && <Fact label={i18n.text(appMessages.referenceFolder)} mark={<FolderDot color={folder.color} />}>{folder.name}</Fact>}
      <Fact label={i18n.text(appMessages.referenceCreated)}>{time(session.created_at)}</Fact>
      <Fact label={i18n.text(appMessages.referenceUpdated)}>{time(session.updated_at)}</Fact>
    </Facts>
  </div>;
}

function ArchivedSessionCard({ session, folder }: { session: ArchivedSession; folder: Folder | null }) {
  const i18n = useI18n();
  const time = useTimeFormatter();
  return <div className="flex min-w-0 flex-col">
    <CardTitle icon={<Archive className="text-muted-foreground" />} title={session.title} muted
      badge={<Badge variant="outline" className="text-muted-foreground">{i18n.text(appMessages.archived)}</Badge>} />
    <Facts>
      <Fact label={i18n.text(appMessages.referenceArchivedAt)}>{time(session.archived_at)}</Fact>
      {folder && <Fact label={i18n.text(appMessages.referenceOriginalFolder)} mark={<FolderDot color={folder.color} />}>{folder.name}</Fact>}
      <Fact label={i18n.text(appMessages.referenceCreated)}>{time(session.created_at)}</Fact>
    </Facts>
    <p className="mt-2.5 border-t border-border/60 pt-2 type-caption text-muted-foreground">{i18n.text(appMessages.referenceRestoreHint)}</p>
  </div>;
}
