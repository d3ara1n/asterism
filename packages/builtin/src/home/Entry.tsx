import { ArrowRight, ArrowUp, Bot, ChevronDown, Folder, FolderOpen, FolderPlus, Layers, Paperclip, Settings, X } from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState, useSyncExternalStore, type DragEvent, type ReactNode } from "react";
import { builtin, StartAgentSession, type SessionResources } from "@asterism-app/builtin-api/contracts";
import {
  useI18n, useRendererApplication, useRendererCalls, useRendererResources, useRendererSettings,
  type RendererPrepareContext, type SessionEntryProps,
} from "@asterism-app/sdk/renderer";
import { belongsTo, type ThinkingLevel, type UiText } from "@asterism-app/sdk/contracts";
import { createMessageDraft, type MessageDraft } from "../agent/conversation/draft";
import { SubmissionIdentity } from "../agent/conversation/submission";
import { AttachFiles, DraftFiles, DraftFileError, fileInputEvents } from "../agent/conversation/Files";
import { classifyFileDrop, droppedDirectoryPaths, isFileDrag } from "../agent/conversation/file-drop";
import { ModelChoices } from "../configuration/ModelChoices";
import { useSettingsConfiguration } from "../configuration/renderer-state";
import { ReadDirectoryDefaults } from "../filesystem/contract";
import { agentsMessages } from "../messages/agents";
import { conversationMessages } from "../messages/conversation";
import { filesystemMessages } from "../messages/filesystem";
import { homeMessages } from "../messages/home";
import { mediaMessages } from "../messages/media";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { failureDisplay } from "@asterism-app/ui/error-display";
import { ConfigurationChoice as Choice } from "@asterism-app/ui/ConfigurationChoice";
import { TooltipHint } from "@asterism-app/ui/tooltip-hint";
import { Attachment, AttachmentAction, AttachmentActions, AttachmentContent, AttachmentTitle } from "@asterism-app/ui/ui/attachment";
import { Button } from "@asterism-app/ui/ui/button";
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@asterism-app/ui/ui/dropdown-menu";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { StatusText } from "@asterism-app/ui/ui/status";
import { InputGroup, InputGroupTextarea, InputGroupAddon } from "@asterism-app/ui/ui/input-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@asterism-app/ui/ui/tooltip";
import { cn } from "@asterism-app/ui/utils";
import { useCreationDirectory } from "../resources/directory";
import {
  directoryBaseName, readHomeAssemblyPreferences, rememberDirectories, toggleCreation, writeHomeAssemblyPreferences,
} from "./assembly-state";

let entry: { draft: MessageDraft; identity: SubmissionIdentity } | undefined;
/** Draft content belongs to the plugin frontend lifetime, independently of Home mounting. */
export async function prepareHomeEntry(context: RendererPrepareContext) {
  const current = { draft: createMessageDraft(() => context.calls.input(StartAgentSession)), identity: new SubmissionIdentity() };
  entry = current;
  context.signal.addEventListener("abort", () => { void current.draft.close(); if (entry === current) entry = undefined; }, { once: true });
}

interface QuickResourceItem {
  readonly id: string;
  readonly label: UiText;
  readonly icon: ReactNode;
  readonly isBuiltin: boolean;
}

export function ConversationEntry({ ready, open, folder }: SessionEntryProps) {
  const i18n = useI18n(), calls = useRendererCalls(), settings = useRendererSettings(), application = useRendererApplication();
  const rendererResources = useRendererResources();
  const creationDirectory = useCreationDirectory();
  if (!entry) throw new Error("The conversation entry has not been prepared.");
  const { draft, identity } = entry;
  const input = useSyncExternalStore(draft.subscribe, draft.getSnapshot);
  const { snapshot, readError } = useSettingsConfiguration();
  const [selectedAgentId, setAgentId] = useState<string | null>(null);
  const agentId = selectedAgentId ?? snapshot?.defaultAgentId ?? null;
  const [model, setModel] = useState<string | null>(null);
  const [thinking, setThinking] = useState<ThinkingLevel | null>(null);
  const [preferences, setPreferences] = useState(readHomeAssemblyPreferences);
  const [directories, setDirectories] = useState<string[]>([]);
  const [browsing, setBrowsing] = useState(false);
  const [fileDrag, setFileDrag] = useState(false);
  useEffect(() => {
    if (!fileDrag) return;
    const clear = () => setFileDrag(false);
    const events = new AbortController();
    const options = { capture: true, signal: events.signal };
    window.addEventListener("drop", clear, options);
    window.addEventListener("dragend", clear, options);
    window.addEventListener("blur", clear, { signal: events.signal });
    return () => events.abort();
  }, [fileDrag]);
  const [busy, setBusy] = useState(false), [error, setError] = useState<UiText | null>(null);
  const pending = useRef(false);
  const supportsLocalPaths = application.capabilities?.pathForFile !== false;
  const pasteEvents = fileInputEvents(draft, busy || !ready, setError);
  const quickResources = useMemo<readonly QuickResourceItem[]>(() => {
    const descriptions = new Map(rendererResources.list().map(item => [item.kind, item]));
    const builtinItems: QuickResourceItem[] = [];
    const externalItems: QuickResourceItem[] = [];
    for (const item of creationDirectory.entries) {
      if (!item.acceptsEmptyInput) continue;
      const description = descriptions.get(item.resourceKind);
      const entry: QuickResourceItem = {
        id: item.id,
        label: description?.label ?? item.id,
        icon: description?.icon ?? <Layers />,
        isBuiltin: belongsTo(builtin.id, item.id),
      };
      if (entry.isBuiltin) builtinItems.push(entry);
      else externalItems.push(entry);
    }
    return [...builtinItems, ...externalItems];
  }, [creationDirectory.entries, rendererResources]);
  const hasBuiltinResources = quickResources.some(item => item.isBuiltin);
  const hasExternalResources = quickResources.some(item => !item.isBuiltin);
  const agent = snapshot?.agents.find(agent => agent.id === agentId && agent.enabled);
  const hasMessage = !!input.text.trim() || !!input.files.length;
  const enabledResources = quickResources.filter(item => preferences.creations.includes(item.id));
  const hasResources = directories.length > 0 || enabledResources.length > 0;
  const canStart = ready && !busy && !input.uploading && !!agent;
  const canSend = canStart && hasMessage;
  const guidance = !snapshot ? null
    : !snapshot.languageModelProviders.length ? { message: homeMessages.setupProvider, action: homeMessages.openProviders, run: () => settings.openHost("providers") }
    : !snapshot.languageModels.length ? { message: homeMessages.setupModel, action: homeMessages.openModels, run: () => settings.openHost("providers") }
    : !snapshot.roles.some(role => role.model !== null) ? { message: homeMessages.setupRole, action: homeMessages.openRoles, run: () => settings.open("asterism.builtin", "roles") }
    : null;

  const updatePreferences = (updater: (current: typeof preferences) => typeof preferences) => {
    setPreferences(current => {
      const next = updater(current);
      writeHomeAssemblyPreferences(next);
      return next;
    });
  };
  const addDirectories = (paths: readonly string[]) => {
    if (!paths.length) return;
    setDirectories(current => {
      const next = [...current];
      for (const path of paths) if (!next.includes(path)) next.push(path);
      return next;
    });
    updatePreferences(current => ({ ...current, recentDirectories: rememberDirectories(current.recentDirectories, paths) }));
  };
  const toggleDirectory = (path: string) => {
    setDirectories(current => current.includes(path) ? current.filter(item => item !== path) : [...current, path]);
    updatePreferences(current => ({ ...current, recentDirectories: rememberDirectories(current.recentDirectories, [path]) }));
  };
  const onFileDrag = (event: DragEvent) => {
    if (!isFileDrag(event.dataTransfer.types)) return;
    event.preventDefault(); event.stopPropagation();
    const { locked, uploading } = draft.getSnapshot();
    const enabled = ready && !busy && !locked && (supportsLocalPaths || !uploading);
    setFileDrag(enabled);
    event.dataTransfer.dropEffect = enabled ? "copy" : "none";
  };
  const onFileDrop = (event: DragEvent) => {
    if (!isFileDrag(event.dataTransfer.types)) return;
    event.preventDefault(); event.stopPropagation();
    setFileDrag(false);
    const { locked, uploading } = draft.getSnapshot();
    if (!ready || busy || locked) return;
    setError(null);
    const dropped = classifyFileDrop(event.dataTransfer);
    if (dropped.directories.length > 0) {
      if (!supportsLocalPaths) {
        setError(mediaMessages.folderDrop);
      } else {
        const paths = droppedDirectoryPaths(dropped.directories, application.pathForFile);
        if (paths === null) setError(homeMessages.foldersUnavailable);
        else addDirectories(paths);
      }
    }
    if (dropped.files.length > 0 && !uploading) void draft.add(dropped.files, setError);
  };
  const toggleResource = (id: string) => {
    updatePreferences(current => ({ ...current, creations: toggleCreation(current.creations, id) }));
  };
  const pickDirectory = async () => {
    if (browsing || busy) return;
    setBrowsing(true);
    setError(null);
    try {
      let initialPath: string | undefined = directories.at(-1) ?? preferences.recentDirectories[0];
      if (!initialPath) {
        try { initialPath = (await calls.invoke(ReadDirectoryDefaults, {}, {})).path; }
        catch { initialPath = undefined; }
      }
      const picked = await application.pickDirectory(initialPath);
      if (picked) addDirectories([picked]);
    } catch {
      setError(filesystemMessages.directoryBrowseFailed);
    } finally { setBrowsing(false); }
  };

  const buildResources = (): SessionResources | undefined => {
    const creations = enabledResources.map(item => item.id);
    const assembled: SessionResources = {
      ...(directories.length ? { directories } : {}),
      ...(creations.length ? { creations } : {}),
    };
    return Object.keys(assembled).length ? assembled : undefined;
  };

  const submit = async (withMessage: boolean) => {
    if (!canStart || !agent || pending.current) return;
    if (withMessage && !hasMessage) return;
    pending.current = true; setBusy(true); setError(null); draft.lock(true);
    const resources = buildResources();
    const value = {
      selection: { agent: agent.id, model, thinking },
      ...(withMessage ? { parts: draft.parts() } : {}),
      ...(resources ? { resources } : {}),
      folderId: folder.id,
    };
    try {
      const result = await calls.invoke(StartAgentSession, { ...value, submissionId: identity.forInput(value) },
        withMessage ? { content: draft.content() } : {});
      if (directories.length) updatePreferences(current => ({ ...current, recentDirectories: rememberDirectories(current.recentDirectories, directories) }));
      identity.accepted();
      if (withMessage) draft.accepted();
      setDirectories([]);
      open(result.sessionId);
    } catch (failure) { setError(failureDisplay(failure, homeMessages.startFailed)); }
    finally { pending.current = false; setBusy(false); draft.lock(false); }
  };

  const directoryLabel = i18n.text(homeMessages.addDirectory);
  const directorySummary = directories.length === 0
    ? directoryLabel
    : directories.length === 1
      ? directoryBaseName(directories[0]!)
      : `${directoryBaseName(directories[0]!)} +${directories.length - 1}`;
  const toolsLabel = i18n.text(homeMessages.tools);
  const toolsSummary = enabledResources.length === 0
    ? toolsLabel
    : enabledResources.length === 1
      ? i18n.text(enabledResources[0]!.label)
      : `${i18n.text(enabledResources[0]!.label)} +${enabledResources.length - 1}`;

  return <>
    <form onPaste={pasteEvents.onPaste} onDragEnterCapture={onFileDrag} onDragOverCapture={onFileDrag} onDropCapture={onFileDrop}
      onDragLeave={event => {
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setFileDrag(false);
      }}
      onSubmit={event => { event.preventDefault(); void submit(true); }}
      aria-label={i18n.text(commonMessages.newConversation)}
      className="relative rounded-xl border bg-card-shell p-1 shadow-(--shadow-lift) transition-[border-color] duration-200 has-[textarea:focus]:border-ring">
      {/* The editor sheet nests one inset and the tray border inside the tray corner, like the conversation composer. */}
      <InputGroup className="relative rounded-[calc(var(--radius)-1px)] border-0 bg-card shadow-(--shadow-sheet) has-[[data-slot=input-group-control]:focus-visible]:ring-0 dark:bg-card">
        <label htmlFor="builtin-first-message" className="sr-only">{i18n.text(homeMessages.firstMessage)}</label>
        <InputGroupTextarea id="builtin-first-message" className="min-h-32 px-4 py-4" rows={4} maxLength={100_000}
          placeholder={i18n.text(homeMessages.homePlaceholder)} value={input.text} disabled={busy}
          onChange={event => draft.setText(event.target.value)} aria-describedby="builtin-entry-status"
          onKeyDown={event => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault(); event.currentTarget.form?.requestSubmit();
          }} />
        <InputGroupAddon align="block-end" className="min-w-0 gap-1">
          <AttachFiles draft={draft} disabled={busy || !ready} /><DraftFiles draft={draft} disabled={busy} />
          {!hasMessage && hasResources && <Button type="button" variant="outline" size="sm" className="shrink-0 rounded-full"
            disabled={!canStart} onClick={() => { void submit(false); }}>
            {i18n.text(homeMessages.openWorkspace)}<ArrowRight data-icon="inline-end" />
          </Button>}
          <IconButton variant="default" className="rounded-full transition-[opacity,transform] active:scale-90" label={i18n.text(commonMessages.sendMessage)} type="submit" disabled={!canSend}><ArrowUp /></IconButton>
        </InputGroupAddon>
        {ready && !busy && fileDrag && <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center gap-2 rounded-[inherit] border border-dashed border-primary bg-card type-caption text-primary-text">
          {supportsLocalPaths ? <FolderPlus className="size-4" /> : <Paperclip className="size-4" />}
          {i18n.text(supportsLocalPaths ? conversationMessages.attachOrLinkFolders : mediaMessages.attach)}
        </div>}
      </InputGroup>
      {hasResources && <div className="flex flex-wrap items-center gap-1 px-1.5 pt-1.5">
        {directories.map(path => {
          const name = directoryBaseName(path);
          const removeLabel = i18n.formatMessage(homeMessages.removeResource, { name });
          return <Attachment key={path} size="xs" className="h-6 min-w-0 max-w-52 flex-nowrap has-data-[slot=attachment-content]:py-0">
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="flex min-w-0 flex-1 items-center gap-1.5">
                  <Folder className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <AttachmentContent><AttachmentTitle className="truncate">{name}</AttachmentTitle></AttachmentContent>
                </span>
              </TooltipTrigger>
              <TooltipContent side="top"><p className="break-all">{path}</p></TooltipContent>
            </Tooltip>
            <AttachmentActions><TooltipHint content={removeLabel}><AttachmentAction type="button" className="size-5" disabled={busy}
              aria-label={removeLabel} aria-description={path} onClick={() => setDirectories(current => current.filter(item => item !== path))}>
              <X />
            </AttachmentAction></TooltipHint></AttachmentActions>
          </Attachment>;
        })}
        {enabledResources.map(({ id, label, icon }) => {
          const text = i18n.text(label);
          const removeLabel = i18n.formatMessage(homeMessages.removeResource, { name: text });
          return <Attachment key={id} size="xs" className="h-6 min-w-0 flex-nowrap has-data-[slot=attachment-content]:py-0">
            <span className="flex shrink-0 items-center text-muted-foreground [&>svg]:size-3.5" aria-hidden="true">{icon}</span>
            <AttachmentContent><AttachmentTitle>{text}</AttachmentTitle></AttachmentContent>
            <AttachmentActions><TooltipHint content={removeLabel}><AttachmentAction type="button" className="size-5" disabled={busy}
              aria-label={removeLabel} onClick={() => toggleResource(id)}>
              <X />
            </AttachmentAction></TooltipHint></AttachmentActions>
          </Attachment>;
        })}
      </div>}
      <div className="flex min-w-0 flex-wrap items-center gap-0.5 px-0.5 pt-1">
        <folder.Picker disabled={busy} />
        <Choice icon={<Bot />} label={i18n.text(commonMessages.agent)} value={agent?.id ?? (agentId ? `${agentId} · ${i18n.text(agentsMessages.unavailableAgent)}` : i18n.text(commonMessages.agent))}
          disabled={!snapshot || busy} selected={agentId ?? ""} onSelect={setAgentId}
          options={snapshot?.agents.filter(agent => agent.enabled).map(agent => ({ value: agent.id, label: agent.id })) ?? []} />
        <ModelChoices configuration={snapshot} agent={agentId} model={model} thinking={thinking} disabled={busy}
          onModelChange={setModel} onThinkingChange={setThinking} />
        <span className="mx-0.5 h-3.5 w-px shrink-0 bg-border" />
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="ghost" size="xs" disabled={busy || !ready || browsing}
              aria-label={directories.length ? `${directoryLabel}: ${directorySummary}` : directoryLabel}
              className={cn("max-w-44 hover:text-foreground", directories.length ? "text-foreground" : "text-muted-foreground")}>
              <FolderPlus /><span className="truncate">{directorySummary}</span><ChevronDown className="opacity-60" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-44 max-w-80">
            <DropdownMenuLabel className="text-xs text-muted-foreground">{directoryLabel}</DropdownMenuLabel>
            <DropdownMenuItem onSelect={() => { void pickDirectory(); }}>
              <FolderOpen /><span>{i18n.text(homeMessages.chooseDirectory)}</span>
            </DropdownMenuItem>
            {preferences.recentDirectories.length > 0 && <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-xs text-muted-foreground">{i18n.text(homeMessages.recentDirectories)}</DropdownMenuLabel>
              {preferences.recentDirectories.map(path => {
                const selected = directories.includes(path);
                return <DropdownMenuCheckboxItem key={path} checked={selected}
                  onSelect={event => event.preventDefault()}
                  onCheckedChange={() => toggleDirectory(path)}>
                  <Folder className="shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm">{directoryBaseName(path)}</div>
                    <div className="type-caption truncate">{path}</div>
                  </div>
                </DropdownMenuCheckboxItem>;
              })}
            </>}
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="ghost" size="xs" disabled={busy || !ready || quickResources.length === 0}
              aria-label={enabledResources.length ? `${toolsLabel}: ${toolsSummary}` : toolsLabel}
              className={cn("max-w-44 hover:text-foreground", enabledResources.length ? "text-foreground" : "text-muted-foreground")}>
              <Layers /><span className="truncate">{toolsSummary}</span><ChevronDown className="opacity-60" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-72 min-w-44 overflow-y-auto">
            <DropdownMenuLabel className="text-xs text-muted-foreground">{toolsLabel}</DropdownMenuLabel>
            {quickResources.map(({ id, label, icon, isBuiltin }, index) => {
              const selected = preferences.creations.includes(id);
              const showSeparator = hasBuiltinResources && hasExternalResources && !isBuiltin && quickResources[index - 1]?.isBuiltin;
              return <Fragment key={id}>
                {showSeparator && <DropdownMenuSeparator />}
                <DropdownMenuCheckboxItem checked={selected}
                  onSelect={event => event.preventDefault()}
                  onCheckedChange={() => toggleResource(id)}>
                  <span className="flex shrink-0 items-center text-muted-foreground [&>svg]:size-4" aria-hidden="true">{icon}</span>
                  <span className="flex-1 truncate">{i18n.text(label)}</span>
                </DropdownMenuCheckboxItem>
              </Fragment>;
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </form>
    <DraftFileError draft={draft} className="mt-2" />
    {(error || readError) && <p role="alert" className="mt-3 text-center"><StatusText tone="error">{i18n.text(error ?? readError ?? "")}</StatusText></p>}
    <div className="mt-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-center">
      <p id="builtin-entry-status" role="status" className="type-caption">{i18n.text(busy ? homeMessages.startingConversation
        : !ready ? commonMessages.statusUnavailable : !snapshot ? (readError ? homeMessages.workbenchHint : commonMessages.loading) : guidance?.message ?? homeMessages.workbenchHint)}</p>
      {ready && !busy && guidance && <Button variant="ghost" size="sm" onClick={guidance.run}><Settings />{i18n.text(guidance.action)}</Button>}
    </div>
  </>;
}
