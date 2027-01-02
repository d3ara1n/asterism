/** SDK renderer entry point: plugin views, application commands, and frontend capabilities; React is shared by the host. */
import { createContext, createElement, useContext, useMemo, type ComponentType, type ReactNode } from "react";
import type { UiText } from "./i18n.ts";
import type { CardAppearance } from "./card.ts";
export type { CardAppearance } from "./card.ts";
export * from "./renderer-i18n.ts";
export * from "./renderer-usage.ts";
import type { ActionContract, CreationContract } from "./commands.ts";
import type { Json } from "./json.ts";
import { reference, type ContractReference, type DataContract, type Presentation } from "./presentation.ts";
import type { ResourceNotice } from "./resource-activity.ts";
import type { ResourceRef } from "./workspace.ts";
import type { RendererSessionSnapshot } from "./renderer-session.ts";
export * from "./renderer-session.ts";
export * from "./renderer-services.ts";
export * from "./renderer-calls.ts";
export * from "./renderer-entries.ts";
export * from "./renderer-creation.ts";
export type * from "./renderer-commands.ts";
export * from "./renderer-tools.ts";
export * from "./renderer-records.ts";
export * from "./renderer-card.ts";
export * from "./renderer-island.ts";
export * from "./renderer-resource-open.ts";
export * from "./renderer-references.ts";
export * from "./renderer-view-state.ts";
import type { CardPanelDefinition, CardPanelView } from "./renderer-card.ts";
import type { RecordRenderer } from "./renderer-records.ts";
export type * from "./renderer-content.ts";
import type { RendererContentInput, RendererInputOptions } from "./renderer-content.ts";
import type { ContentReader } from "./content-runtime.ts";
export type { ContentReader } from "./content-runtime.ts";
import type { CreationEntry } from "./renderer-creation.ts";
import type { RendererCommandGroup } from "./renderer-commands.ts";
import type { ToolRenderer } from "./renderer-tools.ts";
import type { EventSubscriber } from "./events.ts";
import type { PluginCalls } from "./calls.ts";
import type { EntryContract } from "./entries.ts";
import type { RendererCalls } from "./renderer-calls.ts";
import type { RendererEntries } from "./renderer-entries.ts";
import type { z } from "zod";
import type { ChannelContract, ChannelEnd, ChannelValue } from "./channels.ts";
import type { ReferenceTargetProvider } from "./renderer-references.ts";
import type { RendererResourceOpener, RendererResourceLocationActions } from "./renderer-resource-open.ts";

/**
 * The frontend end of a channel. The first listener synchronously receives buffered messages in send order.
 * Closing stops delivery, discards pending messages and resolves closed. Synchronous listener errors are
 * reported and isolated. Listeners handle their own asynchronous failures; delivery does not await them.
 */
export interface RendererChannel<Up extends ChannelValue = ChannelValue, Down extends ChannelValue = ChannelValue> {
  send(data: Up): void;
  onMessage(listener: (data: Down) => void): () => void;
  close(): void;
  readonly closed: Promise<ChannelEnd>;
}

export type RendererReceipt = { ok: true } | { ok: false; error: { code: string; message: string; display?: UiText } };
/**
 * Frontend state retained per object, such as input drafts: survives card remounts, switches between focus containers, and session view disposal;
 * release is called when the object leaves the current session projection through removal or a cursor jump, or is explicitly discarded; state is not restored after application restart.
 */
export interface RendererRetained {
  /** Obtain the value for key, creating it with create on first access; the same object and key return the same instance. Prefix key with the plugin ID to avoid conflicts with other contributors. */
  get<T>(key: string, create: () => T, release?: (value: T) => void | Promise<void>): T;
  /** End retention immediately and call release; no effect if absent. */
  discard(key: string): void;
}
/** Capabilities and view state of the bound resource, independent of session history. */
export interface RendererResourceContext {
  readonly ref: ResourceRef;
  readonly content: ContentReader;
  input<I, O extends Json>(contract: ActionContract<I, O> | CreationContract<I, Json, O>): RendererContentInput;
  readonly view: {
    /** The current object view is operable; ordinary background refreshes and local commits on other objects do not change this value. */
    ready: boolean;
    /** View read error; object action and creation failures are returned through their respective call receipts. */
    error: UiText | null; missing: boolean;
  };
  invoke<I, O extends Json>(contract: ActionContract<I, O>, input: NoInfer<I> & Json, options?: RendererInputOptions): Promise<RendererReceipt>;
  /** Open a duplex channel for this object; the host validates that it is on the current path and routes to its owning plugin. Ends when the object leaves the current set or the connection disconnects. */
  openChannel<Up extends ChannelValue, Down extends ChannelValue>(contract: ChannelContract<Up, Down>): RendererChannel<Up, Down>;
  /** Object-level retained state with a lifecycle managed uniformly by the host. */
  readonly retained: RendererRetained;
}
/** A resource together with the session observation for this render. */
export interface RendererObjectContext extends RendererResourceContext {
  readonly session: {
    /** The fixed observation for this render, even when read later from a callback. */
    snapshot(): RendererSessionSnapshot | null;
    subscribe(listener: () => void): () => void;
    create<I, O extends Json>(contract: CreationContract<I, Json, O>, input: NoInfer<I> & Json, position: { x: number; y: number }, options?: RendererInputOptions): Promise<RendererReceipt>;
    refresh(): Promise<void>;
  };
}
const ResourceContext = createContext<RendererResourceContext | null>(null);
const ObjectContext = createContext<RendererObjectContext | null>(null);
/** Bind both observations at the same boundary. A null value masks any enclosing resource. */
export function RendererObjectProvider({ value, children }: { value: RendererObjectContext | null; children?: ReactNode }) {
  const resource = useMemo<RendererResourceContext | null>(() => value && ({
    ref: value.ref, content: value.content, input: value.input, retained: value.retained,
    invoke: value.invoke, openChannel: value.openChannel, view: value.view,
  }), [value?.ref, value?.content, value?.input, value?.retained, value?.invoke, value?.openChannel, value?.view]);
  return createElement(ResourceContext.Provider, { value: resource }, createElement(ObjectContext.Provider, { value }, children));
}
/** Read resource capabilities and view state without subscribing to changes in session history. */
export function useRendererResource(): RendererResourceContext {
  const resource = useContext(ResourceContext);
  if (!resource) throw new Error("The renderer must be bound to an object.");
  return resource;
}
export function useOptionalRendererObject(): RendererObjectContext | null {
  return useContext(ObjectContext);
}
export function useRendererObject(): RendererObjectContext {
  const object = useContext(ObjectContext);
  if (!object) throw new Error("The renderer must be bound to an object.");
  return object;
}

export interface DynamicIslandStatus {
  working: boolean;
  notice: ResourceNotice["kind"] | null;
  openMain(): void;
}
export type DynamicIslandProps<T extends Json> = DynamicIslandStatus & { data: T };
export interface DynamicIslandEntry {
  resolve(presentation: Presentation, context: RendererObjectContext, status: DynamicIslandStatus):
    { compact?: ReactNode; expanded?: ReactNode } | null;
}

/** Desktop views consume the resource projection, not a mounted card. The host supplies either missing view. */
export function dynamicIslandEntry<T extends Json>(contract: DataContract<T>, views: {
  Compact?: ComponentType<DynamicIslandProps<T>>;
  Expanded?: ComponentType<DynamicIslandProps<T>>;
}): DynamicIslandEntry {
  return { resolve(presentation, context, status) {
    if (presentation.contract.id !== contract.id) return null;
    const parsed = contract.schema.safeParse(presentation.data);
    if (!parsed.success) return null;
    const bind = (View: ComponentType<DynamicIslandProps<T>>) => createElement(RendererObjectProvider, { value: context },
      createElement(View, { ...status, data: parsed.data }));
    return { compact: views.Compact && bind(views.Compact), expanded: views.Expanded && bind(views.Expanded) };
  } };
}

/** Resource type presentation and location opening, independent of card projection. */
export interface ResourceDescription {
  kind: string;
  label: UiText;
  icon: ReactNode;
  /** Default card dimensions available before creation, sharing a declaration with the card renderer. */
  card?: CardAppearance;
  dynamicIsland?: DynamicIslandEntry;
  /** Open an opaque location using this resource's own operation or content surface. The empty location is handled by the host unless a URL fragment is present; returning false for an empty location falls back to locating the resource. */
  open?: RendererResourceOpener;
  /** Selectable internal reference targets. A resource root needs no provider. */
  referenceTargets?: ReferenceTargetProvider;
  /** Additional user actions for a location, independent of its in-app preview format. The ID "open" is reserved for the host. */
  actions?: RendererResourceLocationActions;
  /** The host can deliver or thumbnail a location file. Stored content uses the target resource's current path.
   * Host paths offer OS actions on clients that can access them. */
  locationFiles?(location: string, context: { resource: ResourceRef; calls: RendererCalls; signal?: AbortSignal }): Promise<{
    file?: { ref: import("./files.ts").FileRef; filename: string } | { content: import("./content.ts").ContentRef; filename: string };
    hostPath?: { path: string; directory: boolean };
  }>;
}
export interface CardView extends CardAppearance {
  body: ReactNode;
  /** Title bar contribution that stays mounted while the card is collapsed. */
  header?: ReactNode;
  panels?: readonly CardPanelView[];
}
export interface CardRenderer {
  contract: ContractReference;
  resolve(data: Json, context?: RendererObjectContext): CardView | null;
}
export interface RendererModule {
  resources: ResourceDescription[];
  cards: CardRenderer[];
  tools: ToolRenderer[];
  /** History record views: declare structured titles, landmark details, copyable text, and icons by record contract. */
  records?: RecordRenderer[];
  /** Creation entry points: the host arbitrates menus and drag-and-drop uniformly, with all paths ultimately using the bound creation contract. */
  creations?: CreationEntry[];
  /** Startup preparation: the host invokes modules in parallel before the first screen, and modules initialize their own internal resources; timeouts or failures are logged without blocking startup. */
  prepare?(context: RendererPrepareContext): Promise<void>;
  /** Opt in to the desktop island page's lifetime, independently of workbench preparation and view mounts. */
  prepareIsland?(context: RendererPrepareContext): Promise<void>;
}
type PluginPageIcon = ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" | "false" }>;
export interface PluginSettingsPage {
  /** Stable page identity within the contributing plugin. */
  id: string;
  title: UiText;
  summary: UiText;
  /** Icon component drawn by the host at its own size and color; the host uses a plugin icon when omitted. */
  icon?: PluginPageIcon;
  /** A directly addressable location within a page; an empty location means the root page. */
  locations?: readonly string[];
  Body: ComponentType<{ location?: string }>;
}
/** Host folder selection for the next session started from the entry. */
export interface SessionEntryFolder {
  /** Selected folder identity, or null for no folder; pass it as the `folderId` session creation option. */
  readonly id: string | null;
  /** Host-rendered folder control for the entry's own toolbar; selection and folder creation stay with the host. */
  readonly Picker: ComponentType<{ disabled?: boolean }>;
}
export interface EntryViewProps<I = Json, O = Json> {
  active: boolean;
  ready: boolean;
  /** Invoke this entry's backend contract to assemble and initialize a session. */
  start(input: I, options?: { signal?: AbortSignal; content?: RendererContentInput }): Promise<O>;
  /** Create a content upload input scoped to this entry contract. */
  input(): RendererContentInput;
  open(sessionId: string): void;
  folder: SessionEntryFolder;
}
/** Frontend presentation bound to a backend EntryContract for interactive surfaces such as Home. */
export interface PluginEntryView {
  readonly contract: EntryContract;
  readonly Body: ComponentType<EntryViewProps<Json, Json>>;
}
export function entryView<Input extends z.ZodType<Json>, Output extends z.ZodType<Json>>(
  contract: EntryContract<Input, Output>,
  definition: { Body: ComponentType<EntryViewProps<z.input<Input> & Json, z.output<Output>>> },
): PluginEntryView {
  return Object.freeze({ contract, Body: definition.Body as ComponentType<EntryViewProps<Json, Json>> });
}
export interface PluginMainViewProps {
  /** False while another host screen, such as Settings, covers the main screen. */
  active: boolean;
}
/** An application-wide destination, independent of the current session. */
export interface PluginMainView {
  /** Stable view identity within the contributing plugin. */
  id: string;
  title: UiText;
  /** Icon drawn by the host; a plugin icon is used when omitted. */
  icon?: PluginPageIcon;
  /** Content of the host's main island. Use useRendererIsland to open detail islands. */
  Body: ComponentType<PluginMainViewProps>;
}
/** Frontend plugins contribute application surfaces and services; resource views are composed from modules. */
export interface RendererPlugin {
  modules?: readonly RendererModule[];
  settings?: readonly PluginSettingsPage[];
  mainViews?: readonly PluginMainView[];
  /** Application palette groups, attributed to this plugin independently of resource views. */
  commands?: readonly RendererCommandGroup[];
  /** Interactive views bound to backend entry contracts (displayed on Home). */
  entries?: readonly PluginEntryView[];
  prepare?(context: RendererPrepareContext): Promise<void>;
  closing?(): void | Promise<void>;
}
export function defineRendererPlugin(plugin: RendererPlugin): RendererPlugin { return plugin; }
export interface RendererPrepareContext {
  /** Typed calls for frontend module-level services; cancellation propagates with the preparation scope. */
  readonly calls: RendererCalls;
  /** Typed entries for starting backend entry points and scoping draft content uploads. */
  readonly entries: RendererEntries;
  /** Global subscriptions bound to the module lifecycle, cleaned up on failure, timeout, or application shutdown. */
  readonly events: EventSubscriber;
  /** Triggered when the host stops waiting due to timeout or shutdown; the module should stop promptly. */
  readonly signal: AbortSignal;
}

// Track the resolver itself: wrapping or overriding resolve can introduce a dependency on context.
const projectionResolvers = new WeakSet<CardRenderer["resolve"]>();

/** A standard card can be resolved without context and bound at each mounted slot instead. */
export function isProjectionCardRenderer(renderer: CardRenderer): boolean {
  return projectionResolvers.has(renderer.resolve);
}

/** Type erasure occurs only at the registration boundary; components receive data that has passed contract validation. */
export function cardRenderer<T extends Json>(
  contract: DataContract<T>,
  definition: CardAppearance & {
    Body: ComponentType<{ data: T }>;
    /** Renders `CardHeader` from the projection; it stays mounted while the card is collapsed and the body is not. */
    Header?: ComponentType<{ data: T }>;
    panels?: readonly CardPanelDefinition<T>[];
  },
): CardRenderer {
  const { Body, Header, panels, ...appearance } = definition;
  const ids = new Set<string>();
  for (const panel of panels ?? []) {
    if (!panel.id.trim() || panel.id !== panel.id.trim()) throw new Error("Card panel IDs must be non-empty and trimmed.");
    if (ids.has(panel.id)) throw new Error(`Duplicate card panel ID: ${panel.id}`);
    ids.add(panel.id);
  }
  const renderer: CardRenderer = { contract: reference(contract), resolve(raw, context) {
    const parsed = contract.schema.safeParse(raw);
    if (!parsed.success) return null;
    const bind = (node: ReactNode) => context ? createElement(RendererObjectProvider, { value: context }, node) : node;
    return { ...appearance, body: bind(createElement(Body, { data: parsed.data })),
      header: Header ? bind(createElement(Header, { data: parsed.data })) : undefined,
      panels: panels?.map(({ Body: PanelBody, ...panel }) => ({
        ...panel, body: bind(createElement(PanelBody, { data: parsed.data })),
      })) };
  } };
  projectionResolvers.add(renderer.resolve);
  return renderer;
}
