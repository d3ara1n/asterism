import { useContext, useRef, useState, type ReactElement, type ReactNode } from "react";
import { Copy, FileText, Link2, MoreHorizontal, Pencil, Share2 } from "lucide-react";
import { toast } from "sonner";
import { Agent } from "@asterism-app/builtin-api/contracts";
import type { ResourceRef } from "@asterism-app/sdk/contracts";
import { useI18n, useRendererResourceNavigation } from "@asterism-app/sdk/renderer";
import { IconButton, Button, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, ActionMenu, ActionMenuContent, ActionMenuGroup, ActionMenuItem, ActionMenuTarget, ActionMenuTrigger, JsonView, ScrollArea, cn } from "@asterism-app/sdk/ui";
import { commonMessages } from "../../messages/common";
import { conversationMessages as messages } from "../../messages/conversation";
import { editorMessages } from "../../messages/editor";
import { formatAgentTurnReference } from "../reference";
import type { TimelineItem } from "./timeline";
import { MessageTimestamp } from "./MessageTimestamp";
import { EditMessageContext } from "./MessageEditing";

import { ConversationShareContext } from "./share/share-context";
import { shareMessages } from "../../messages/share";
import shared from "../../shared/shared.module.css";
import styles from "./timeline.module.css";

type Message = Extract<TimelineItem, { kind: "message" }>;

/** The message surface and its footer share one object menu; the composer remains outside this scope. */
export function MessageFooter({ resource, node, text, children }: {
  resource: ResourceRef; node: Message; text: string; children: (footer: ReactNode) => ReactElement;
}) {
  const i18n = useI18n();
  const agent = resource.kind === Agent.kind;
  const navigation = useRendererResourceNavigation();
  const share = useContext(ConversationShareContext);
  const edit = useContext(EditMessageContext);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [copying, setCopying] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  const copy = async (value: string) => {
    setCopying(true);
    try {
      await navigator.clipboard.writeText(value);
      toast.success(i18n.text(messages.inputCopied));
    } catch (error) {
      console.error("Input could not be copied.", error);
      toast.error(i18n.text(messages.inputCopyFailed));
    } finally { setCopying(false); }
  };
  const copyReference = async () => {
    setCopying(true);
    try {
      const title = (await navigation.resolve(resource).catch(() => null))?.title ?? i18n.text(commonMessages.kindAgent);
      await navigator.clipboard.writeText(formatAgentTurnReference(resource.id, node.id, title, text));
      toast.success(i18n.text(editorMessages.referenceCopied));
    } catch (error) {
      console.error("Turn reference could not be copied.", error);
      toast.error(i18n.text(editorMessages.referenceCopyFailed));
    } finally { setCopying(false); }
  };
  // Use the saved input parts, including event frontmatter, without reading attachment bytes or source resources.
  const details = () => ({ id: node.id, createdAt: node.createdAt, sender: node.sender, parts: node.parts, startsTurn: node.startsTurn });
  const footer = <div className={shared.row}>
    <MessageTimestamp createdAt={node.createdAt} />
    <div className={cn("nodrag nopan nokey", styles.messageActions)}>
      {agent && node.sender.kind === "user" && <IconButton size="icon-xs" label={i18n.text(messages.editInput)} disabled={!edit}
        onClick={event => edit?.({ node, origin: event.currentTarget })}><Pencil /></IconButton>}
      {text && <IconButton size="icon-xs" label={i18n.text(messages.copyInput)} disabled={copying} onClick={() => { void copy(text); }}><Copy /></IconButton>}
      {agent && <IconButton size="icon-xs" label={i18n.text(editorMessages.copyReference)} disabled={copying} onClick={() => { void copyReference(); }}><Link2 /></IconButton>}
      {share && <IconButton size="icon-xs" label={i18n.text(shareMessages.share)} onClick={event => share(node.id, event.currentTarget)}><Share2 /></IconButton>}
      <ActionMenuTrigger asChild><Button ref={more} variant="ghost" size="icon-xs"
        aria-label={i18n.text(messages.inputMoreActions)}><MoreHorizontal /></Button></ActionMenuTrigger>
    </div>
  </div>;
  return <Dialog open={detailsOpen} onOpenChange={setDetailsOpen}>
    <ActionMenu>
      <ActionMenuTarget asChild>{children(footer)}</ActionMenuTarget>
      <ActionMenuContent align="end" className="nodrag nopan nokey"
        onCloseAutoFocus={event => { if (detailsOpen) event.preventDefault(); }}>
        <ActionMenuGroup>
          <ActionMenuItem onSelect={() => setDetailsOpen(true)}><FileText />{i18n.text(messages.inputDetails)}</ActionMenuItem>
        </ActionMenuGroup>
      </ActionMenuContent>
    </ActionMenu>
    <DialogContent size="wide" aria-describedby={undefined}
      onCloseAutoFocus={event => { event.preventDefault(); more.current?.focus(); }}
      className={cn("nodrag nopan nokey", styles.detailsDialog)}>
      <DialogHeader className={styles.detailsDialogHeader}><DialogTitle>{i18n.text(messages.inputDetails)}</DialogTitle></DialogHeader>
      <ScrollArea className={styles.detailsScroll} contentClassName={styles.detailsScrollContent} viewportClassName={styles.detailsScrollViewport}
        viewportProps={{ tabIndex: 0, role: "region", "aria-label": i18n.text(messages.inputDetails) }}>
        {detailsOpen && <JsonView scrollable={false} value={details()} />}
      </ScrollArea>
      <DialogFooter className={shared.shrink}>
        <Button variant="outline" disabled={copying} onClick={() => { void copy(JSON.stringify(details(), null, 2)); }}><Copy />{i18n.text(messages.copyInputDetails)}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
