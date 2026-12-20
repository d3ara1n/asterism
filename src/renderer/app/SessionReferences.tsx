import { useCallback, type ReactNode } from "react";
import { MessagesSquare } from "lucide-react";
import type { AppSnapshot } from "@asterism-app/runtime/shared/contracts";
import { ReferenceCard, ReferenceSessionsProvider } from "@asterism-app/ui/reference-chip";
import { existingFolder } from "../features/folders/context";
import { appMessages } from "../messages/app";
import { useI18n } from "../shared/i18n";
import { toast } from "../shared/toast";

/** Both hover and navigation resolve the workspace ID, never the authored link label. */
function resolveSession(snapshot: AppSnapshot | null, id: string) {
  if (!snapshot) return null;
  const session = snapshot.sessions.find(item => item.id === id) ?? snapshot.archivedSessions.find(item => item.id === id);
  if (!session) return null;
  const lifecycle = "archived_at" in session ? "archived" : session.sleeping ? "sleeping" : "active";
  return {
    id: session.id, title: session.title, lifecycle,
    completed: "completed" in session && session.completed,
    folderName: existingFolder(snapshot.folders, session.folder_id)?.name ?? null,
  } as const;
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
  return <ReferenceSessionsProvider value={{
    list,
    card: sessionId => <SessionReferenceCard snapshot={snapshot} sessionId={sessionId} />,
    async open(sessionId) {
      const session = resolveSession(snapshot, sessionId);
      if (!session) toast.error(i18n.text(appMessages.sessionMissing));
      else if (session.lifecycle === "archived") toast.info(i18n.text(appMessages.sessionArchived));
      else await onOpen(session.id);
    },
  }}>{children}</ReferenceSessionsProvider>;
}

function SessionReferenceCard({ snapshot, sessionId }: { snapshot: AppSnapshot | null; sessionId: string }) {
  const session = resolveSession(snapshot, sessionId);
  const i18n = useI18n();
  const status = session && [
    i18n.text(appMessages[session.lifecycle]),
    session.completed && i18n.text(appMessages.completed),
    session.folderName,
  ].filter(Boolean).join(" · ");
  return <ReferenceCard icon={<MessagesSquare className="text-folder-green" />} title={session?.title ?? sessionId}
    loading={!snapshot} missing={!!snapshot && !session} description={status} />;
}
