import { TooltipHint } from "./tooltip-hint";
import { InlineLinkLabel } from "./inline-link-label";
import { Children, cloneElement, createContext, isValidElement, use, useContext, useEffect, useMemo, useRef, useState, type ComponentProps, type ComponentType, type ReactNode } from "react";
import { LanguageModelCatalog, formatModelExpression, parseAgentUrl, parseModelUrl, parseResourceUrl, parseSessionUrl, parseSkillUrl, resourceUrl, type ModelExpression, type ResourceRef, type UiText } from "@asterism-app/sdk/contracts";
import { useI18n, useRendererCatalogs, useRendererResourceNavigation, useRendererResources, type RendererResourceIdentity } from "@asterism-app/sdk/renderer";
import type { ReferenceKind, ReferenceSession } from "@asterism-app/sdk/ui";
import { AtSign, BookOpen, Box, Cpu, Link2, MessagesSquare, X, type LucideIcon } from "lucide-react";
import { cn } from "./utils";
import { commonMessages } from "./messages/common";
import { failureDisplay } from "./error-display";
import { referenceKind, splitReferenceLabel } from "./references";
import { Badge } from "./ui/badge";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "./ui/hover-card";
import { ScrollArea } from "./ui/scroll-area";
import { Spinner } from "./ui/spinner";
import { ContextMenu, ContextMenuTrigger, ContextMenuContent, ContextMenuGroup, ContextMenuItem } from "./ui/context-menu";
import { useResourceLocationActions } from "./resource-location-actions";
import { ModelReferenceDetails } from "./model-reference-details";

/**
 * Reference schemes have distinct icons and tones: chip faces tint their border and fill, link faces their underline.
 * The face derives only from the link itself so it stays fixed while the workbench changes; the hover card shows current state.
 */
type KindStyle = { icon: LucideIcon; iconTone: string; chip: string; link: string };
const kindStyles: Record<ReferenceKind, KindStyle> = {
  skill: { icon: BookOpen, iconTone: "text-folder-violet", chip: "border-folder-violet/30 bg-folder-violet/10",
    link: "decoration-folder-violet/40 hover:decoration-folder-violet" },
  resource: { icon: Box, iconTone: "text-folder-blue", chip: "border-folder-blue/30 bg-folder-blue/10",
    link: "decoration-folder-blue/40 hover:decoration-folder-blue" },
  model: { icon: Cpu, iconTone: "text-folder-teal", chip: "border-folder-teal/30 bg-folder-teal/10",
    link: "decoration-folder-teal/40 hover:decoration-folder-teal" },
  session: { icon: MessagesSquare, iconTone: "text-folder-green", chip: "border-folder-green/30 bg-folder-green/10",
    link: "decoration-folder-green/40 hover:decoration-folder-green" },
  agent: { icon: AtSign, iconTone: "text-folder-amber", chip: "border-folder-amber/30 bg-folder-amber/10",
    link: "decoration-folder-amber/40 hover:decoration-folder-amber" },
};
const unknownStyle: KindStyle = { icon: Link2, iconTone: "text-muted-foreground", chip: "border-border bg-muted",
  link: "decoration-muted-foreground/40 hover:decoration-muted-foreground" };

/**
 * Chip metrics match body text. Line boxes fill the content box (height minus the 1px borders), so the label's text is
 * vertically centered. A zero-width strut with the same line box is the only item in baseline alignment: the chip's
 * baseline is the label's, and align-baseline puts it on the surrounding text's baseline. The strut stands in for the
 * label because the truncating label clips overflow, which can drop its baseline.
 */
const chipLine = "leading-[1.125rem]";

/** Carry the first-colon boundary across inline Markdown nodes without changing their text or formatting. */
function ReferenceLabel({ children }: { children: ReactNode }) {
  let inSupplement = false;
  const render = (nodes: ReactNode): ReactNode => Children.map(nodes, node => {
    if (inSupplement) return <span className="text-muted-foreground">{node}</span>;
    if (typeof node === "string") {
      const { primary, supplement } = splitReferenceLabel(node);
      if (supplement === null) return node;
      inSupplement = true;
      return <>{primary}<span className="text-muted-foreground">{supplement}</span></>;
    }
    if (isValidElement<{ children?: ReactNode }>(node) && node.props.children !== undefined) {
      return cloneElement(node, undefined, render(node.props.children));
    }
    return node;
  });
  return render(children);
}

/** Chip presentation for references that stand apart from text, such as composer input. */
export function ReferenceChipFace({ href, children, selected = false, onRemove, hint, className, ...props }: ComponentProps<"span"> & {
  href: string; selected?: boolean; hint?: string;
  /** Present in the composer; omitted where the chip is read-only. */
  onRemove?(): void;
}) {
  const i18n = useI18n();
  const kind = referenceKind(href);
  const { icon: Icon, iconTone, chip } = kind ? kindStyles[kind] : unknownStyle;
  return <span data-reference-chip="" data-kind={kind ?? undefined} {...props}
    className={cn("mx-0.5 inline-flex h-5 max-w-60 select-none items-center rounded-md border px-1 align-baseline text-xs font-medium text-foreground no-underline",
      chip, selected && "ring-2 ring-ring", className)}>
    <Icon className={cn("mr-1 size-3.5 shrink-0", iconTone)} aria-hidden />
    <span className={cn("w-0 self-baseline", chipLine)} aria-hidden>{"\u200b"}</span>
    <TooltipHint content={hint}><span className={cn("truncate", chipLine)} translate="no"><ReferenceLabel>{children}</ReferenceLabel></span></TooltipHint>
    {onRemove && <TooltipHint content={i18n.text(commonMessages.removeReference)}><button type="button" tabIndex={-1}
      className="-mr-0.5 ml-1 inline-flex size-4 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
      aria-label={i18n.text(commonMessages.removeReference)}
      // Keep the editor selection; deleting must not move focus out of the composer.
      onMouseDown={event => event.preventDefault()}
      onClick={onRemove}><X className="size-3" /></button></TooltipHint>}
  </span>;
}

/**
 * Link presentation for references inside rendered prose. The label keeps the body color and wraps like ordinary text;
 * the icon and a faint underline carry the kind, and the underline turns solid on hover.
 */
function ReferenceLinkFace({ href, children, selected = false, hint, className, ...props }: ComponentProps<"span"> & {
  href: string; selected?: boolean; hint?: string;
}) {
  const kind = referenceKind(href);
  const { icon: Icon, iconTone, link } = kind ? kindStyles[kind] : unknownStyle;
  return <TooltipHint content={hint}><span data-reference-link="" data-kind={kind ?? undefined} {...props}
    className={cn("rounded-sm text-foreground underline decoration-1 underline-offset-4 transition-colors", link, selected && "ring-2 ring-ring", className)}>
    <InlineLinkLabel icon={<Icon className={cn("size-full", iconTone)} />}>
      <span translate="no"><ReferenceLabel>{children}</ReferenceLabel></span>
    </InlineLinkLabel>
  </span></TooltipHint>;
}

/**
 * Source presentation for the object that owns a panel's content, placed before the panel title: muted text that
 * yields to the title, with the kind and current state in the hover card rather than on the face.
 */
function ReferenceSourceFace({ href: _href, children, selected = false, hint, className, ...props }: ComponentProps<"span"> & {
  href: string; selected?: boolean; hint?: string;
}) {
  return <TooltipHint content={hint}><span data-reference-source="" {...props}
    className={cn("min-w-0 cursor-default truncate rounded-sm text-sm text-muted-foreground transition-colors duration-(--motion-fast) ease-(--ease-out) hover:text-foreground",
      selected && "ring-2 ring-ring", className)} translate="no"><ReferenceLabel>{children}</ReferenceLabel></span></TooltipHint>;
}

export type ReferenceAppearance = "chip" | "link" | "source";

/**
 * Skill names resolve through the Agent paradigm's catalog, which this package does not import.
 * The paradigm provides the hover card and the preview opener; without a provider, skill chips stay static.
 */
export interface ReferenceOpenOptions {
  readonly focus?: boolean;
}

export interface ReferenceSkills {
  Card: ComponentType<{ name: string; path: string | undefined }>;
  open(name: string, path: string | undefined, origin: HTMLElement, options?: ReferenceOpenOptions): Promise<unknown>;
}
const Skills = createContext<ReferenceSkills | null>(null);
export const ReferenceSkillsProvider = Skills.Provider;

/**
 * Agent names resolve through the Agent paradigm against the current session's Agents.
 * The paradigm supplies the hover card and opener; without a provider, agent chips stay static.
 */
export interface ReferenceAgents {
  Card: ComponentType<{ sessionId: string; name: string }>;
  open(sessionId: string, name: string, origin: HTMLElement, options?: ReferenceOpenOptions): Promise<unknown>;
}
const Agents = createContext<ReferenceAgents | null>(null);
export const ReferenceAgentsProvider = Agents.Provider;

/** Workspace navigation belongs to the host, independently of any resource linked to an Agent. */
interface ReferenceSessions {
  list(): readonly ReferenceSession[];
  card(sessionId: string): ReactNode;
  open(sessionId: string): Promise<unknown>;
}
const Sessions = createContext<ReferenceSessions | null>(null);
export const ReferenceSessionsProvider = Sessions.Provider;
export function useReferenceSessions(): readonly ReferenceSession[] {
  const list = useContext(Sessions)?.list;
  return useMemo(() => list?.() ?? [], [list]);
}

/**
 * A reference with a hover card of the target's current state.
 * Resource references need the session that the resource ID belongs to. openable activates the target on click;
 * input surfaces such as the composer omit it because the reference is still being composed.
 * appearance "link" flows with surrounding prose, and "source" names the owner of a panel's content before its title;
 * onRemove applies only to the chip appearance.
 */
export function ReferenceChip({ href, sessionId, children, openable = false, selected, onRemove, appearance = "chip" }: {
  href: string; sessionId?: string; children: ReactNode; openable?: boolean; selected?: boolean; onRemove?(): void;
  appearance?: ReferenceAppearance;
}) {
  const skills = useContext(Skills);
  const agents = useContext(Agents);
  const navigation = useRendererResourceNavigation();
  const [pending, setPending] = useState(false);
  const skill = parseSkillUrl(href);
  const resource = skill ? null : parseResourceUrl(href);
  const agent = skill || resource ? null : parseAgentUrl(href);
  const model = parseModelUrl(href);
  const session = parseSessionUrl(href);
  const sessions = session ? use(Sessions) : null;
  const card = skill ? skills && <skills.Card name={skill.name} path={skill.path} />
    : session ? sessions?.card(session.sessionId)
    : resource && sessionId ? <ResourceCard sessionId={sessionId} id={resource.resourceId} location={resource.fragment === undefined ? resource.location : `${resource.location}#${resource.fragment}`} />
    : agent && sessionId ? agents && <agents.Card sessionId={sessionId} name={agent.name} />
    : model ? <ModelCard model={model} /> : null;
  const activate = !openable ? null
    : session ? sessions && (() => sessions.open(session.sessionId))
    : skill ? skills && ((origin: HTMLElement, options?: ReferenceOpenOptions) => skills.open(skill.name, skill.path, origin, options))
    : resource && sessionId ? (origin: HTMLElement, options?: ReferenceOpenOptions) => navigation.open({ sessionId, id: resource.resourceId }, resource.location, { origin, fragment: resource.fragment, focus: options?.focus })
    : agent && sessionId ? agents && ((origin: HTMLElement, options?: ReferenceOpenOptions) => agents.open(sessionId, agent.name, origin, options)) : null;
  const runActivate = (origin: HTMLElement, options?: ReferenceOpenOptions) => {
    if (!activate || pending) return;
    setPending(true);
    void activate(origin, options).finally(() => setPending(false));
  };
  const faceProps = { href, selected, hint: card ? undefined : href, tabIndex: model ? 0 : undefined,
    className: model ? "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" : undefined };
  const face = appearance === "link" ? <ReferenceLinkFace {...faceProps}>{children}</ReferenceLinkFace>
    : appearance === "source" ? <ReferenceSourceFace {...faceProps}>{children}</ReferenceSourceFace>
    : <ReferenceChipFace {...faceProps} onRemove={onRemove}>{children}</ReferenceChipFace>;
  // data-reference exempts the anchor from prose link styling, which would otherwise underline the face in the link color.
  const trigger = activate ? <a href={href} data-reference="" className="no-underline" aria-disabled={pending || undefined}
    onMouseDown={event => { if (event.button === 1) event.preventDefault(); }}
    onAuxClick={event => {
      event.preventDefault();
      if (event.button === 1) runActivate(event.currentTarget, { focus: false });
    }}
    onClick={event => {
      event.preventDefault();
      const focus = !(event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey);
      runActivate(event.currentTarget, { focus });
    }}>{face}</a> : face;
  const hoverTrigger = card ? <HoverCardTrigger asChild>{trigger}</HoverCardTrigger> : trigger;
  const menuTrigger = openable && resource && sessionId
    ? <ResourceReferenceMenu resource={{ sessionId, id: resource.resourceId }} location={resource.location} fragment={resource.fragment}>{hoverTrigger}</ResourceReferenceMenu>
    : hoverTrigger;
  if (!card) return menuTrigger;
  return <HoverCard openDelay={400} closeDelay={100}>
    {menuTrigger}
    <HoverCardContent side="top" align="start" className={cn("w-72 max-w-[var(--radix-hover-card-content-available-width)] overflow-hidden p-0", model && "w-80", agent && "w-64")}>
      <ScrollArea className="max-h-[calc(var(--radix-hover-card-content-available-height)-2px)] rounded-[inherit]"
        viewportClassName="h-auto" contentClassName={agent && agents ? "p-0" : "p-3"}>
        {card}
      </ScrollArea>
    </HoverCardContent>
  </HoverCard>;
}

/** The menu resolves capabilities only when opened; the reference's normal click remains unchanged. */
function ResourceReferenceMenu({ resource, location, fragment, children }: {
  resource: Pick<ResourceRef, "sessionId" | "id">; location: string; fragment?: string; children: ReactNode;
}) {
  const i18n = useI18n();
  const [open, setOpen] = useState(false);
  const origin = useRef<HTMLElement | null>(null);
  const { actions, loading, error, pending, run } = useResourceLocationActions(resource, location, open, fragment);
  return <ContextMenu onOpenChange={setOpen}>
    <ContextMenuTrigger asChild onContextMenu={event => { origin.current = event.currentTarget; }}>{children}</ContextMenuTrigger>
    <ContextMenuContent onCloseAutoFocus={event => {
      // An action may have already moved focus to the opened destination.
      const doc = origin.current?.ownerDocument;
      if (doc?.activeElement && doc.activeElement !== doc.body) event.preventDefault();
    }}>
      <ContextMenuGroup>
        {loading ? <ContextMenuItem disabled><Spinner />{i18n.text(commonMessages.loading)}</ContextMenuItem>
          : error ? <ContextMenuItem disabled>{i18n.text(error)}</ContextMenuItem>
          : actions.length ? actions.map(action => <ContextMenuItem key={action.id} disabled={pending !== null}
            onSelect={() => void run(action, origin.current)}>{action.icon}{i18n.text(action.label)}</ContextMenuItem>)
          : <ContextMenuItem disabled>{i18n.text(commonMessages.noLocationActions)}</ContextMenuItem>}
      </ContextMenuGroup>
    </ContextMenuContent>
  </ContextMenu>;
}

/** Hover card layout shared by reference kinds: identity row, optional description, then monospaced details. */
export function ReferenceCard({ icon, title, missing = false, loading = false, error = null, description, details = [], children }: {
  icon: ReactNode; title: string; missing?: boolean; loading?: boolean; error?: UiText | null;
  description?: ReactNode; details?: readonly (string | null | undefined)[]; children?: ReactNode;
}) {
  const i18n = useI18n();
  return <div className="flex min-w-0 flex-col gap-1.5">
    <div className="flex min-w-0 items-center gap-2">
      <span className="flex shrink-0 [&_svg]:size-4" aria-hidden>{icon}</span>
      <span className="min-w-0 flex-1 truncate text-sm font-medium" translate="no">{title}</span>
      {loading && <Spinner className="size-3.5 text-muted-foreground" />}
      {missing && <Badge variant="outline">{i18n.text(commonMessages.referenceMissing)}</Badge>}
    </div>
    {error && <p className="type-caption text-destructive">{i18n.text(error)}</p>}
    {description && <p className="type-caption line-clamp-4">{description}</p>}
    {details.filter(Boolean).map((detail, index) => <TooltipHint key={index} content={detail}><p className="type-caption truncate font-mono" translate="no">{detail}</p></TooltipHint>)}
    {children}
  </div>;
}

type Read<T> = { status: "loading" } | { status: "ready"; value: T } | { status: "error"; error: UiText };

/** Read the resource's current identity once per mount; hover cards mount when opened, so each hover reads current state. */
function useResourceIdentity(sessionId: string, id: string): Read<RendererResourceIdentity | null> {
  const navigation = useRendererResourceNavigation();
  const [read, setRead] = useState<Read<RendererResourceIdentity | null>>({ status: "loading" });
  useEffect(() => {
    let active = true;
    setRead({ status: "loading" });
    navigation.resolve({ sessionId, id }).then(
      value => { if (active) setRead({ status: "ready", value }); },
      error => { if (active) setRead({ status: "error", error: failureDisplay(error, commonMessages.referenceUnavailable) }); });
    return () => { active = false; };
  }, [navigation, sessionId, id]);
  return read;
}

function ResourceCard({ sessionId, id, location }: { sessionId: string; id: string; location: string }) {
  const i18n = useI18n();
  const resources = useRendererResources();
  const read = useResourceIdentity(sessionId, id);
  const found = read.status === "ready" ? read.value : null;
  const description = found ? resources.get(found.ref.kind) : null;
  return <ReferenceCard icon={description?.icon ?? <Box className="text-muted-foreground" />}
    title={found?.title ?? id} loading={read.status === "loading"} missing={read.status === "ready" && !found}
    error={read.status === "error" ? read.error : null}
    description={description && i18n.text(description.label)} details={[location]} />;
}

/** Mounted on hover and resolved from the current configuration; the chip label remains authored text. */
function ModelCard({ model: address }: { model: ModelExpression }) {
  const catalogs = useRendererCatalogs();
  const catalog = catalogs.get(LanguageModelCatalog);
  const expression = formatModelExpression(address);
  const provider = catalog?.languageModelProviders.find(entry => entry.id === address.provider);
  const model = provider && catalog?.languageModels.find(entry => entry.providerId === address.provider && entry.modelId === address.model);
  return <ReferenceCard icon={<Cpu className="text-folder-teal" />} title={model?.name ?? expression}
    loading={!catalog && !catalogs.error} missing={catalog !== null && !model} error={catalogs.error}
    description={provider?.name} details={[expression]}>
    {model && provider && <ModelReferenceDetails model={model} enabled={model.enabled && provider.enabled} />}
  </ReferenceCard>;
}

/** Title-bar source naming the resource that owns the shown content; the kind label stands in until the title is read and when the resource is absent. */
export function ResourceSource({ resource }: { resource: ResourceRef }) {
  const i18n = useI18n();
  const resources = useRendererResources();
  const read = useResourceIdentity(resource.sessionId, resource.id);
  const title = read.status === "ready" && read.value ? read.value.title : i18n.text(resources.get(resource.kind).label);
  return <ReferenceChip href={resourceUrl(resource.id, "")} sessionId={resource.sessionId} appearance="source">{title}</ReferenceChip>;
}
