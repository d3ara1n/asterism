import { HoverCard, HoverCardContent, HoverCardTrigger } from "@asterism-app/ui/ui/hover-card";
import { Spinner } from "@asterism-app/ui/ui/spinner";
import { cn } from "@asterism-app/ui/utils";
import type { ResourceActivity } from "@asterism-app/sdk/contracts";
import { Check, Clock, Coffee, History, Moon } from "lucide-react";
import { useEffect, useMemo, useState, type ReactElement } from "react";
import type { AppSnapshot } from "@asterism-app/runtime/shared/contracts";
import type { Folder } from "@asterism-app/runtime/shared/folders";
import type { SessionPreview } from "@asterism-app/runtime/shared/session";
import { FolderDot } from "../features/folders/marks";
import { appMessages } from "../messages/app";
import { useModuleViews } from "../modules/views";
import { useI18n } from "../shared/i18n";
import type { ResourceNoticeMark } from "./resource-status";
import { SessionStatusRows } from "./SessionStatus";
import type { SessionPreviewCache } from "./session-preview-cache";
import { selectPreviewHistory, summarizePreviewObjects } from "./session-preview-model";
import { formatPreviewTime } from "./updated-time";

type SessionSummary = AppSnapshot["sessions"][number];

type LoadState =
  | { status: "idle" }
  | { status: "loading"; preview: SessionPreview | null }
  | { status: "ready"; preview: SessionPreview }
  | { status: "error" };

/**
 * Unified sidebar session preview card: combines full title, metadata, live resource status,
 * current workbench objects, and recent activity without waking sleeping sessions.
 */
export function SessionPreviewCard({ session, folder, activities, notices, now, ready, menuOpen, cache, children }: {
  session: SessionSummary;
  folder: Folder | undefined;
  activities: readonly ResourceActivity[];
  notices: readonly ResourceNoticeMark[];
  now: number;
  ready: boolean;
  menuOpen: boolean;
  cache: SessionPreviewCache;
  children: (dismiss: () => void) => ReactElement;
}) {
  const i18n = useI18n();
  const views = useModuleViews();
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState<LoadState>({ status: "idle" });
  const visible = open && !menuOpen;

  useEffect(() => {
    if (menuOpen) setOpen(false);
  }, [menuOpen]);

  useEffect(() => {
    if (!visible || !ready) return;
    const cached = cache.peek(session.id, session.updated_at);
    if (cached) {
      setLoaded({ status: "ready", preview: cached });
      return;
    }
    let active = true;
    setLoaded(previous => ({
      status: "loading",
      preview: previous.status === "ready" && previous.preview.sessionId === session.id ? previous.preview : null,
    }));
    void cache.read(session.id, session.updated_at).then(preview => {
      if (!active) return;
      setLoaded(preview ? { status: "ready", preview } : { status: "error" });
    });
    return () => { active = false; };
  }, [visible, ready, cache, session.id, session.updated_at]);

  const preview = loaded.status === "ready" ? loaded.preview : loaded.status === "loading" ? loaded.preview : null;
  const resources = useMemo(() => preview ? summarizePreviewObjects(preview.objects) : null, [preview]);
  const history = useMemo(() => preview ? selectPreviewHistory(preview, views, i18n) : [], [preview, views, i18n]);
  const hasLiveStatus = activities.length > 0 || notices.length > 0;
  const updatedLabel = i18n.formatMessage(appMessages.previewUpdated, {
    time: formatPreviewTime(i18n.locale, Date.parse(session.updated_at), now),
  });

  return <HoverCard open={visible} closeDelay={120} onOpenChange={next => setOpen(next && !menuOpen)}>
    <HoverCardTrigger asChild onFocus={event => {
      if (!event.target.matches(":focus-visible")) event.preventDefault();
    }}>
      {children(() => setOpen(false))}
    </HoverCardTrigger>
    <HoverCardContent side="right" align="start" sideOffset={8} collisionPadding={8}
      className="w-80 overflow-hidden p-0" aria-label={session.title}>
      <div className="space-y-1.5 px-3 pt-3 pb-2.5">
        <p className="line-clamp-2 text-sm leading-snug font-semibold break-words text-foreground">{session.title}</p>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1 tabular-nums">
            <Clock aria-hidden="true" className="size-3 shrink-0" />
            {updatedLabel}
          </span>
          {folder && <span className="inline-flex min-w-0 items-center gap-1.5">
            <FolderDot color={folder.color} />
            <span className="max-w-28 truncate">{folder.name}</span>
          </span>}
          {session.sleeping && <span className="inline-flex items-center gap-1">
            <Moon aria-hidden="true" className="size-3 shrink-0" />
            {i18n.text(appMessages.sleeping)}
          </span>}
          {!session.sleeping && session.keepAwake && <span className="inline-flex items-center gap-1">
            <Coffee aria-hidden="true" className="size-3 shrink-0" />
            {i18n.text(appMessages.keepAwake)}
          </span>}
          {session.completed && <span className="inline-flex items-center gap-1">
            <Check aria-hidden="true" className="size-3 shrink-0" />
            {i18n.text(appMessages.completed)}
          </span>}
        </div>
      </div>

      {hasLiveStatus && <div className="border-t border-border/60 px-1 py-1">
        <SessionStatusRows activities={activities} notices={notices} />
      </div>}

      {ready && <div className="space-y-2.5 border-t border-border/60 px-3 py-2.5">
        {loaded.status === "loading" && !preview ? (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Spinner className="size-3" />
            <span>{i18n.text(appMessages.previewLoading)}</span>
          </div>
        ) : loaded.status === "error" ? (
          <p className="text-xs text-muted-foreground">{i18n.text(appMessages.previewUnavailable)}</p>
        ) : preview && resources ? (
          resources.total === 0 && history.length === 0 ? (
            <p className="text-xs text-muted-foreground">{i18n.text(appMessages.previewEmpty)}</p>
          ) : <>
            {resources.total > 0 && <div className="flex flex-wrap gap-1.5">
              {resources.visible.map(object => {
                const description = views.resource(object.kind);
                return <span key={object.id}
                  className="inline-flex max-w-full items-center gap-1.5 rounded-sm bg-secondary px-1.5 py-0.5 text-xs text-secondary-foreground">
                  <span aria-hidden="true" className="flex shrink-0 items-center text-muted-foreground [&_svg]:size-3.5">{description.icon}</span>
                  <span className="max-w-36 truncate">{object.title}</span>
                </span>;
              })}
              {resources.overflow > 0 && (
                <span className="inline-flex items-center rounded-sm bg-secondary px-1.5 py-0.5 text-xs tabular-nums text-muted-foreground">
                  +{resources.overflow}
                </span>
              )}
            </div>}
            {history.length > 0 && <ul className="space-y-1.5">
              {history.map((item, index) => {
                const latest = index === history.length - 1;
                return <li key={item.id} className="flex items-start gap-2 text-xs leading-relaxed">
                  {item.icon && <span aria-hidden="true" className="mt-0.5 flex shrink-0 items-center text-muted-foreground [&_svg]:size-3.5">{item.icon}</span>}
                  <p className={cn("min-w-0 flex-1 line-clamp-2 break-words", latest ? "text-foreground" : "text-muted-foreground")}>
                    {item.sourceTitle && <span className="font-medium text-foreground/80">{item.sourceTitle} · </span>}
                    {item.text}
                  </p>
                </li>;
              })}
            </ul>}
          </>
        ) : null}
      </div>}

      {preview && preview.totalCount > 0 && (
        <div className="flex items-center justify-between gap-2 border-t border-border/60 px-3 py-1.5 text-xs tabular-nums text-muted-foreground">
          <span className="truncate">
            {i18n.formatMessage(appMessages.previewRecords, { count: preview.timelineCount })}
            {preview.branchCount > 1 && ` · ${i18n.formatMessage(appMessages.previewBranches, { count: preview.branchCount })}`}
          </span>
          {preview.rewound && <span className="inline-flex shrink-0 items-center gap-1">
            <History aria-hidden="true" className="size-3 shrink-0" />
            {i18n.text(appMessages.previewRewound)}
          </span>}
        </div>
      )}
    </HoverCardContent>
  </HoverCard>;
}
