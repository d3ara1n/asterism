import { ArrowRight, ArrowUp, Bot, ChevronDown, Folder, FolderOpen, FolderPlus, Layers, Paperclip, Settings, X } from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState, useSyncExternalStore, type DragEvent, type ReactNode } from "react";
import { builtin, ConversationEntry, type SessionResources } from "@asterism-app/builtin-api/contracts";
import {
  useI18n, useRendererApplication, useRendererCalls, useRendererResources, useRendererSettings,
  type EntryViewProps, type RendererPrepareContext,
} from "@asterism-app/sdk/renderer";
import type { z } from "zod";
import { belongsTo, type Json, type ThinkingLevel, type UiText } from "@asterism-app/sdk/contracts";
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
import { commonMessages, failureDisplay, ConfigurationChoice as Choice, TooltipHint, Attachment, AttachmentAction, AttachmentActions, AttachmentContent, AttachmentTitle, Button, DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger, IconButton, StatusText, InputGroup, InputGroupTextarea, InputGroupAddon, Tooltip, TooltipContent, TooltipTrigger, cn } from "@asterism-app/sdk/ui";
import { useCreationDirectory } from "../resources/directory";
import {
  directoryBaseName, readHomeAssemblyPreferences, rememberDirectories, toggleCreation, writeHomeAssemblyPreferences,
} from "./assembly-state";
import shared from "../shared/shared.module.css";
import styles from "./home.module.css";

let entry: { draft: MessageDraft; identity: SubmissionIdentity } | undefined;
/** Draft content belongs to the plugin frontend lifetime, independently of Home mounting. */
export async function prepareHomeEntry(context: RendererPrepareContext) {
  const current = { draft: createMessageDraft(() => context.entries.input(ConversationEntry)), identity: new SubmissionIdentity() };
  entry = current;
  context.signal.addEventListener("abort", () => { void current.draft.close(); if (entry === current) entry = undefined; }, { once: true });
}

interface QuickResourceItem {
  readonly id: string;
  readonly label: UiText;
  readonly icon: ReactNode;
  readonly isBuiltin: boolean;
}

export function ConversationEntryBody({ ready, start, open, folder }: EntryViewProps<z.input<typeof ConversationEntry.input> & Json, z.output<typeof ConversationEntry.output>>) {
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
      const result = await start({ ...value, submissionId: identity.forInput(value) },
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
      className={styles.composerShell}>
      {/* The editor sheet nests one inset and the tray border inside the tray corner, like the conversation composer. */}
      <InputGroup className={styles.composerSheet}>
        <label htmlFor="builtin-first-message" className={shared.srOnly}>{i18n.text(homeMessages.firstMessage)}</label>
        <InputGroupTextarea id="builtin-first-message" className={styles.composerInput} rows={4} maxLength={100_000}
          placeholder={i18n.text(homeMessages.homePlaceholder)} value={input.text} disabled={busy}
          onChange={event => draft.setText(event.target.value)} aria-describedby="builtin-entry-status"
          onKeyDown={event => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault(); event.currentTarget.form?.requestSubmit();
          }} />
        <InputGroupAddon align="block-end" className={styles.composerAddon}>
          <AttachFiles draft={draft} disabled={busy || !ready} /><DraftFiles draft={draft} disabled={busy} />
          {!hasMessage && hasResources && <Button type="button" variant="outline" size="sm" className={styles.openWorkspaceButton}
            disabled={!canStart} onClick={() => { void submit(false); }}>
            {i18n.text(homeMessages.openWorkspace)}<ArrowRight data-icon="inline-end" />
          </Button>}
          <IconButton variant="default" className={styles.sendButton} label={i18n.text(commonMessages.sendMessage)} type="submit" disabled={!canSend}><ArrowUp /></IconButton>
        </InputGroupAddon>
        {ready && !busy && fileDrag && <div className={cn("type-caption", styles.dropOverlay)}>
          {supportsLocalPaths ? <FolderPlus size={16} /> : <Paperclip size={16} />}
          {i18n.text(supportsLocalPaths ? conversationMessages.attachOrLinkFolders : mediaMessages.attach)}
        </div>}
      </InputGroup>
      {hasResources && <div className={styles.resourceChips}>
        {directories.map(path => {
          const name = directoryBaseName(path);
          const removeLabel = i18n.formatMessage(homeMessages.removeResource, { name });
          return <Attachment key={path} size="xs" className={cn(styles.resourceChip, styles.directoryChip)}>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className={styles.directoryChipLabel}>
                  <Folder size={14} className={shared.shrinkMuted} aria-hidden="true" />
                  <AttachmentContent><AttachmentTitle>{name}</AttachmentTitle></AttachmentContent>
                </span>
              </TooltipTrigger>
              <TooltipContent side="top"><p className={shared.breakAll}>{path}</p></TooltipContent>
            </Tooltip>
            <AttachmentActions><TooltipHint content={removeLabel}><AttachmentAction type="button" className={styles.chipRemoveAction} disabled={busy}
              aria-label={removeLabel} aria-description={path} onClick={() => setDirectories(current => current.filter(item => item !== path))}>
              <X />
            </AttachmentAction></TooltipHint></AttachmentActions>
          </Attachment>;
        })}
        {enabledResources.map(({ id, label, icon }) => {
          const text = i18n.text(label);
          const removeLabel = i18n.formatMessage(homeMessages.removeResource, { name: text });
          return <Attachment key={id} size="xs" className={styles.resourceChip}>
            <span className={styles.resourceChipIcon} aria-hidden="true">{icon}</span>
            <AttachmentContent><AttachmentTitle>{text}</AttachmentTitle></AttachmentContent>
            <AttachmentActions><TooltipHint content={removeLabel}><AttachmentAction type="button" className={styles.chipRemoveAction} disabled={busy}
              aria-label={removeLabel} onClick={() => toggleResource(id)}>
              <X />
            </AttachmentAction></TooltipHint></AttachmentActions>
          </Attachment>;
        })}
      </div>}
      <div className={styles.toolbar}>
        <folder.Picker disabled={busy} />
        <Choice icon={<Bot />} label={i18n.text(commonMessages.agent)} value={agent?.id ?? (agentId ? `${agentId} · ${i18n.text(agentsMessages.unavailableAgent)}` : i18n.text(commonMessages.agent))}
          disabled={!snapshot || busy} selected={agentId ?? ""} onSelect={setAgentId}
          options={snapshot?.agents.filter(agent => agent.enabled).map(agent => ({ value: agent.id, label: agent.id })) ?? []} />
        <ModelChoices configuration={snapshot} agent={agentId} model={model} thinking={thinking} disabled={busy}
          onModelChange={setModel} onThinkingChange={setThinking} />
        <span className={styles.toolbarDivider} />
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="ghost" size="xs" disabled={busy || !ready || browsing}
              aria-label={directories.length ? `${directoryLabel}: ${directorySummary}` : directoryLabel}
              className={cn(styles.pickerButton, directories.length > 0 && shared.foreground)}>
              <FolderPlus /><span className={shared.truncate}>{directorySummary}</span><ChevronDown className={styles.pickerChevron} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className={styles.directoryMenuContent}>
            <DropdownMenuLabel className={styles.menuLabel}>{directoryLabel}</DropdownMenuLabel>
            <DropdownMenuItem onSelect={() => { void pickDirectory(); }}>
              <FolderOpen /><span>{i18n.text(homeMessages.chooseDirectory)}</span>
            </DropdownMenuItem>
            {preferences.recentDirectories.length > 0 && <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className={styles.menuLabel}>{i18n.text(homeMessages.recentDirectories)}</DropdownMenuLabel>
              {preferences.recentDirectories.map(path => {
                const selected = directories.includes(path);
                return <DropdownMenuCheckboxItem key={path} checked={selected}
                  onSelect={event => event.preventDefault()}
                  onCheckedChange={() => toggleDirectory(path)}>
                  <Folder size={16} className={shared.shrinkMuted} />
                  <div className={shared.grow}>
                    <div className={styles.directoryOptionName}>{directoryBaseName(path)}</div>
                    <div className={cn("type-caption", shared.truncate)}>{path}</div>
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
              className={cn(styles.pickerButton, enabledResources.length > 0 && shared.foreground)}>
              <Layers /><span className={shared.truncate}>{toolsSummary}</span><ChevronDown className={styles.pickerChevron} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className={styles.toolsMenuContent}>
            <DropdownMenuLabel className={styles.menuLabel}>{toolsLabel}</DropdownMenuLabel>
            {quickResources.map(({ id, label, icon, isBuiltin }, index) => {
              const selected = preferences.creations.includes(id);
              const showSeparator = hasBuiltinResources && hasExternalResources && !isBuiltin && quickResources[index - 1]?.isBuiltin;
              return <Fragment key={id}>
                {showSeparator && <DropdownMenuSeparator />}
                <DropdownMenuCheckboxItem checked={selected}
                  onSelect={event => event.preventDefault()}
                  onCheckedChange={() => toggleResource(id)}>
                  <span className={styles.toolOptionIcon} aria-hidden="true">{icon}</span>
                  <span className={shared.truncateGrow}>{i18n.text(label)}</span>
                </DropdownMenuCheckboxItem>
              </Fragment>;
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </form>
    <DraftFileError draft={draft} className={styles.draftError} />
    {(error || readError) && <p role="alert" className={styles.submitError}><StatusText tone="error">{i18n.text(error ?? readError ?? "")}</StatusText></p>}
    <div className={styles.statusFooter}>
      <p id="builtin-entry-status" role="status" className="type-caption">{i18n.text(busy ? homeMessages.startingConversation
        : !ready ? commonMessages.statusUnavailable : !snapshot ? (readError ? homeMessages.workbenchHint : commonMessages.loading) : guidance?.message ?? homeMessages.workbenchHint)}</p>
      {ready && !busy && guidance && <Button variant="ghost" size="sm" onClick={guidance.run}><Settings />{i18n.text(guidance.action)}</Button>}
    </div>
  </>;
}
