import { useId, useRef, useState } from "react";
import { Check, MoreHorizontal, Network, Pencil, Plus, Settings2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { CardHeader, useI18n, useRendererResource, type RendererReceipt } from "@asterism-app/sdk/renderer";
import { commonMessages, TooltipHint, ActionMenu, ActionMenuContent, ActionMenuGroup, ActionMenuItem, ActionMenuTarget, ActionMenuTrigger, Button, EmptyState, Field, FieldLabel, IconButton, Input, ItemGroup, ListRow, ListRowAction, OptimisticSwitch, Popover, PopoverAnchor, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger, Spinner, StatefulButton, VirtualList, cn } from "@asterism-app/sdk/ui";
import { ConfigureMeshConnection, CreateMeshChannel, DeleteMeshChannel, RenameMeshChannel, SelectMeshChannel, type MeshCardData } from "./contract";
import { meshMessages as messages } from "../messages/mesh";
import styles from "./mesh.module.css";

import shared from "../shared/shared.module.css";
type Channel = MeshCardData["channels"][number];

/** Each entry gates only its own channel update; later updates from other entries win in processing order. */
function useChannelAction(onError?: (message: string) => void) {
  const object = useRendererResource(), i18n = useI18n();
  const gate = useRef(false);
  const [pending, setPending] = useState(false), [error, setError] = useState<string | null>(null);
  const fail = (message: string) => { setError(message); onError?.(message); };
  const run = async (work: () => Promise<RendererReceipt>) => {
    if (gate.current || !object.view.ready) return false;
    gate.current = true; setPending(true); setError(null);
    try {
      const receipt = await work();
      if (receipt.ok) return true;
      fail(receipt.error.display ? i18n.text(receipt.error.display) : i18n.text(messages.failed));
      return false;
    } catch (failure) {
      console.error("Mesh channel update failed.", failure);
      fail(i18n.text(messages.failed));
      return false;
    } finally { gate.current = false; setPending(false); }
  };
  return { object, ready: object.view.ready, pending, error, run, clearError: () => setError(null) };
}

function ChannelError({ error }: { error: string | null }) {
  return error ? <p role="alert" className={cn("type-caption", styles.channelError)}>{error}</p> : null;
}

/** The draft takes the title when the popover opens; projection updates do not overwrite input being edited. */
function ChannelNameForm({ initial, submitLabel, pending, error, onSubmit, onCancel }: {
  initial: string; submitLabel: string; pending: boolean; error: string | null; onSubmit(title: string): void; onCancel(): void;
}) {
  const i18n = useI18n(), id = useId();
  const [title, setTitle] = useState(initial);
  const trimmed = title.trim();
  const unchanged = !trimmed || trimmed === initial.trim();
  return <form className={shared.toolStackSpacious} onSubmit={event => { event.preventDefault(); if (!pending && !unchanged) onSubmit(trimmed); }}>
    <Field className={styles.nameField}>
      <FieldLabel htmlFor={id} className="type-label">{i18n.text(messages.name)}</FieldLabel>
      <Input id={id} autoFocus required maxLength={160} disabled={pending} value={title}
        onFocus={event => event.currentTarget.select()} onChange={event => setTitle(event.target.value)}
        onKeyDown={event => {
          if (event.key === "Enter" && (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)) event.preventDefault();
        }} />
    </Field>
    <ChannelError error={error} />
    <div className={styles.popoverActions}>
      <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={onCancel}>{i18n.text(commonMessages.cancel)}</Button>
      <StatefulButton type="submit" size="sm" busy={pending} disabled={unchanged}>{submitLabel}</StatefulButton>
    </div>
  </form>;
}

/** Creation joins the new channel; the trigger sits in the card titlebar. */
function CreateChannel() {
  const i18n = useI18n(), action = useChannelAction();
  const [open, setOpen] = useState(false);
  const label = i18n.text(messages.create);
  return <Popover open={open} onOpenChange={next => {
    if (next) { action.clearError(); setOpen(true); } else if (!action.pending) setOpen(false);
  }}>
    <IconButton label={label} disabled={!action.ready} asChild><PopoverTrigger><Plus /></PopoverTrigger></IconButton>
    <PopoverContent align="end" className={styles.popover}>
      <ChannelNameForm initial="" submitLabel={i18n.text(commonMessages.create)} pending={action.pending} error={action.error}
        onCancel={() => setOpen(false)}
        onSubmit={async title => { if (await action.run(() => action.object.invoke(CreateMeshChannel, { title }))) setOpen(false); }} />
    </PopoverContent>
  </Popover>;
}

function ConnectionSettings({ allowed }: { allowed: boolean }) {
  const i18n = useI18n(), action = useChannelAction(), id = useId();
  const label = i18n.text(messages.connectionSettings);
  return <Popover onOpenChange={open => { if (open) action.clearError(); }}>
    <IconButton label={label} disabled={!action.ready} asChild><PopoverTrigger><Settings2 /></PopoverTrigger></IconButton>
    <PopoverContent align="end" className={styles.popover}>
      <PopoverHeader>
        <PopoverTitle>{label}</PopoverTitle>
        <PopoverDescription id={`${id}-description`}>{i18n.text(messages.allowAgentSwitchDescription)}</PopoverDescription>
      </PopoverHeader>
      <Field orientation="horizontal">
        <FieldLabel htmlFor={id}>{i18n.text(messages.allowAgentSwitch)}</FieldLabel>
        <OptimisticSwitch id={id} size="sm" aria-describedby={`${id}-description`} checked={allowed} disabled={!action.ready}
          onCommit={allowAgentSwitch => action.run(() => action.object.invoke(ConfigureMeshConnection, { allowAgentSwitch }))} />
      </Field>
      <ChannelError error={action.error} />
    </PopoverContent>
  </Popover>;
}

/** Title bar: the connected channel, or the missing connection, stays visible when the card is collapsed. */
export function MeshHeader({ data }: { data: MeshCardData }) {
  const i18n = useI18n();
  const channel = data.channels.find(item => item.id === data.channelId);
  return <CardHeader
    status={channel ? undefined : { tone: "warning", label: i18n.text(messages.disconnected) }}
    summary={channel && <><bdi>{channel.title}</bdi> · {i18n.formatMessage(messages.agents, { count: channel.agents })}</>}
    actions={<><CreateChannel /><ConnectionSettings allowed={data.allowAgentSwitch} /></>} />;
}

/**
 * Selecting a row connects the Mesh to that channel. Rename and delete open from the row menu, or its context menu,
 * in a popover anchored to the row; the popover keeps its last view while it closes.
 */
function ChannelRow({ channel, selected }: { channel: Channel; selected: boolean }) {
  const i18n = useI18n();
  const selection = useChannelAction(message => { toast.error(message); });
  const edit = useChannelAction();
  const [open, setOpen] = useState(false), [view, setView] = useState<"rename" | "delete">("rename");
  const handOff = useRef(false);
  const show = (next: "rename" | "delete") => { handOff.current = true; edit.clearError(); setView(next); setOpen(true); };
  const close = () => { if (!edit.pending) setOpen(false); };
  const actionsLabel = i18n.text(messages.actions);
  return <Popover open={open} onOpenChange={next => { if (!next) close(); }}>
    <ActionMenu>
      <ActionMenuTarget asChild disabled={!edit.ready}>
        <PopoverAnchor asChild><div role="listitem">
          <ListRow size="sm" contentClassName={styles.channelRowContent} selected={selected} disabled={!selection.ready}
            title={<span className={shared.truncate}>{channel.title}</span>} fullTitle={channel.title}
            description={i18n.formatMessage(messages.agents, { count: channel.agents })}
            trailing={selection.pending ? <Spinner className={styles.pendingSpinner} />
              : selected ? <Check aria-hidden="true" size={16} className={shared.primaryText} /> : undefined}
            onOpen={() => {
              if (!selected) void selection.run(() => selection.object.invoke(SelectMeshChannel, { channelId: channel.id }));
            }}
            actions={<TooltipHint content={actionsLabel}><ActionMenuTrigger asChild>
              <ListRowAction aria-label={actionsLabel} disabled={!edit.ready}><MoreHorizontal /></ListRowAction>
            </ActionMenuTrigger></TooltipHint>} />
        </div></PopoverAnchor>
      </ActionMenuTarget>
      <ActionMenuContent align="end" onCloseAutoFocus={event => {
        // The selected item moves focus into the popover; the menu does not take it back.
        if (handOff.current) { event.preventDefault(); handOff.current = false; }
      }}>
        <ActionMenuGroup>
          <ActionMenuItem onSelect={() => show("rename")}><Pencil />{i18n.text(messages.rename)}…</ActionMenuItem>
          <ActionMenuItem variant="destructive" onSelect={() => show("delete")}><Trash2 />{i18n.text(messages.delete)}…</ActionMenuItem>
        </ActionMenuGroup>
      </ActionMenuContent>
    </ActionMenu>
    <PopoverContent align="end" className={styles.popover}>
      {view === "rename"
        ? <ChannelNameForm initial={channel.title} submitLabel={i18n.text(messages.save)} pending={edit.pending} error={edit.error} onCancel={close}
          onSubmit={async title => {
            if (await edit.run(() => edit.object.invoke(RenameMeshChannel, { channelId: channel.id, title }))) setOpen(false);
          }} />
        : <>
          <PopoverHeader>
            <PopoverTitle className={styles.deleteTitle}>{i18n.formatMessage(messages.deleteTitle, { title: channel.title })}</PopoverTitle>
            <PopoverDescription>{i18n.text(messages.deleteConfirm)}</PopoverDescription>
          </PopoverHeader>
          <ChannelError error={edit.error} />
          <div className={styles.popoverActions}>
            <Button size="sm" variant="ghost" disabled={edit.pending} onClick={close}>{i18n.text(commonMessages.cancel)}</Button>
            <StatefulButton size="sm" variant="destructive" busy={edit.pending} onClick={async () => {
              if (await edit.run(() => edit.object.invoke(DeleteMeshChannel, { channelId: channel.id }))) setOpen(false);
            }}>{i18n.text(messages.delete)}</StatefulButton>
          </div>
        </>}
    </PopoverContent>
  </Popover>;
}

export function MeshCard({ data }: { data: MeshCardData }) {
  const i18n = useI18n();
  if (!data.channels.length) return <EmptyState className={cn("nodrag nopan", styles.emptyState)} icon={<Network />} label={i18n.text(messages.noChannels)} />;
  return <ItemGroup aria-label={i18n.text(messages.channels)} className={cn("nodrag nopan", shared.fillY)}>
    <VirtualList data={data.channels} viewportClassName={styles.channelListViewport}>
      {channel => <ChannelRow key={channel.id} channel={channel} selected={channel.id === data.channelId} />}
    </VirtualList>
  </ItemGroup>;
}
