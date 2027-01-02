import { createContext, useContext, type ComponentType, type ReactNode } from "react";
import type { Json } from "./json.ts";
import type { ContentRef } from "./content.ts";
import type { ContentReader } from "./content-runtime.ts";
import type { PreviewSource } from "./renderer-content.ts";
import type { DataContract } from "./presentation.ts";
import type { ConfigContract } from "./config.ts";
import type { ModelLiveBlock } from "./models.ts";
import type { AnyToolRenderProps, ToolView } from "./renderer-tools.ts";
import type { EventSubscriber } from "./events.ts";
import type { ResourceDescription } from "./renderer.ts";
import type { UiText } from "./i18n.ts";

/** Statically registered resource presentation and opening behavior. */
export interface RendererResources {
  list(): readonly ResourceDescription[];
  get(kind: string): ResourceDescription;
}
export interface RendererCatalogs { get<T extends Json>(contract: DataContract<T>): T | null; error: UiText | null }
export interface RendererTools {
  resolve(props: AnyToolRenderProps): ToolView & { props: AnyToolRenderProps };
  preparation(name: string): string;
  /** Localized name of a tool by its model-facing name and implementation contract; null when no view declares one. */
  label(name: string, implementation: string | null): string | null;
  /** Static icon of a tool by the same identity; null when no view declares one. */
  icon(name: string, implementation: string | null): ReactNode;
}
/** Current live blocks for display. Inactive cards can skip updates until presentation resumes. */
export interface RendererModels { readonly blocks: readonly (ModelLiveBlock & { readonly group?: string })[] }
/** Session-wide history navigation for object views. The host resolves the record's parent and checks resource disposal notices. */
export interface RendererHistory {
  /** Session-wide availability, independent of the selected record. */
  readonly canRewind: boolean;
  /** Mount for a selected record until onClose, which runs on cancellation or successful completion. */
  readonly RewindDialog: ComponentType<{
    beforeRecordId: string;
    title: UiText;
    description: UiText;
    confirmLabel: UiText;
    disabled?: boolean;
    onClose(): void;
    /** Await rewind once preparation succeeds. Return true after navigation and local work succeed, or false to keep the dialog open. */
    onConfirm?(rewind: () => Promise<boolean>): Promise<boolean>;
    onCloseAutoFocus?(event: Event, completed: boolean): void;
  }>;
}
export interface RendererNavigation { home(): void }
const Resources = createContext<RendererResources | null>(null);
const Catalogs = createContext<RendererCatalogs | null>(null);
const Tools = createContext<RendererTools | null>(null);
const Models = createContext<RendererModels | null>(null);
const History = createContext<RendererHistory | null>(null);
const Navigation = createContext<RendererNavigation | null>(null);
const Events = createContext<EventSubscriber | null>(null);
export const RendererEventsProvider = Events.Provider;
/** Global typed subscriptions; components should close subscriptions they establish during effect cleanup. */
export function useRendererEvents(): EventSubscriber { return required(useContext(Events), "events"); }
export const RendererResourcesProvider = Resources.Provider;
export const RendererCatalogsProvider = Catalogs.Provider;
export const RendererToolsProvider = Tools.Provider;
export const RendererModelsProvider = Models.Provider;
export const RendererHistoryProvider = History.Provider;
export const RendererNavigationProvider = Navigation.Provider;
function required<T>(value: T | null, name: string): T {
  if (value === null) throw new Error(`Renderer ${name} must be provided by the host.`);
  return value;
}
export function useRendererResources(): RendererResources { return required(useContext(Resources), "resources"); }
export function useRendererCatalogs(): RendererCatalogs { return required(useContext(Catalogs), "catalogs"); }
export function useRendererTools(): RendererTools { return required(useContext(Tools), "tools"); }
export function useRendererModels(): RendererModels { return required(useContext(Models), "models"); }
export function useRendererHistory(): RendererHistory { return required(useContext(History), "history"); }
export function useRendererNavigation(): RendererNavigation { return required(useContext(Navigation), "navigation"); }

/** Renderer access to plugin configuration: the host decodes by contract and updates on change notifications after settings are saved; can read only this plugin's configuration. */
export interface RendererConfiguration<T extends Json> {
  value: T;
  status: "saved" | "defaults" | "invalid";
  ready: boolean;
  error: UiText | null;
}
export interface RendererConfigs {
  get<T extends Json>(contract: ConfigContract<T>): RendererConfiguration<T>;
  save<T extends Json>(contract: ConfigContract<T>, value: NoInfer<T>): Promise<void>;
  reset(contract: ConfigContract): Promise<void>;
  refresh(): Promise<void>;
}
const Configs = createContext<RendererConfigs | null>(null);
export const RendererConfigsProvider = Configs.Provider;
export function useRendererConfig<T extends Json>(contract: ConfigContract<T>): T {
  return required(useContext(Configs), "configs").get(contract).value;
}
/** Custom settings pages use managed configuration; writes are validated in the backend, and successful writes synchronously publish a new snapshot. */
export function useRendererConfiguration<T extends Json>(contract: ConfigContract<T>) {
  const configs = required(useContext(Configs), "configs");
  return { ...configs.get(contract), save: (value: T) => configs.save(contract, value), reset: () => configs.reset(contract), refresh: configs.refresh };
}

export interface RendererSettingsNavigation {
  open(pluginId: string, pageId: string, location?: string): void;
  openHost(pageId: string): void;
}
const SettingsNavigation = createContext<RendererSettingsNavigation | null>(null);
export const RendererSettingsNavigationProvider = SettingsNavigation.Provider;
/** Open plugin settings without binding the current resource or session. */
export function useRendererSettings(): RendererSettingsNavigation { return required(useContext(SettingsNavigation), "settings navigation"); }

/** One zero-copy GPU frame delivered by the host shell to a LiveSurface subscriber. */
export interface LiveSurfaceFrame {
  /** Caller receives ownership of the VideoFrame and MUST call frame.close() once drawn or discarded. */
  readonly frame: VideoFrame;
  /** Logical CSS pixel width of the rendered surface. */
  readonly width: number;
  /** Logical CSS pixel height of the rendered surface. */
  readonly height: number;
}

/**
 * Generic host capability for subscribing to zero-copy GPU frames identified by a host-issued surfaceId.
 * Reusable by any real-time visual plugin (embedded web surfaces, remote desktop, device mirroring, 3D viewports).
 */
export interface LiveSurfaceServices {
  subscribe(surfaceId: string, onFrame: (frame: LiveSurfaceFrame) => void): () => void;
}

/** One active read-only directory preview mounted on an isolated cross-origin preview origin. */
export interface HtmlPreviewMount {
  readonly url: string;
  dispose(): Promise<void>;
}

/** Read-only static HTML. A network mount opens a temporary port on explicit user request. */
export interface DirectoryPreviewServices {
  readonly network?: boolean;
  mountDirectory(root: string, entry: string, signal?: AbortSignal): Promise<HtmlPreviewMount>;
}

/** Hosts with both directory preview and the offline widget frame. */
export interface HtmlPreviewServices extends DirectoryPreviewServices {
  readonly sandboxUrl: string;
}

/** Application-wide frontend capabilities shared by plugin interfaces. */
export interface RendererApplicationServices {
  readonly platform: "darwin" | "win32" | "linux";
  /** Optional host shell capability flags; omitted fields default to available for backward compatibility. */
  readonly capabilities?: {
    readonly pickDirectory?: boolean;
    readonly pathForFile?: boolean;
    readonly openLocalFile?: boolean;
    readonly showLocalFile?: boolean;
    readonly liveSurface?: boolean;
    readonly htmlPreview?: boolean;
    readonly oauth?: boolean;
    /** The host offers the desktop Dynamic Island, independent of the user's enablement preference. */
    readonly dynamicIsland?: boolean;
  };
  /** Available on desktop hosts that support zero-copy GPU frame delivery (`capabilities.liveSurface === true`). */
  readonly liveSurface?: LiveSurfaceServices;
  /** Available on hosts that provide isolated cross-origin HTML preview origins (`capabilities.htmlPreview === true`). */
  readonly htmlPreview?: HtmlPreviewServices;
  /** Static preview independent of offline widget availability. */
  readonly directoryPreview?: DirectoryPreviewServices;
  preferences(pluginId: string): import("./renderer-creation.ts").RendererPreferences;
  /** Choose an existing directory on the runtime machine. Cancellation returns null. */
  pickDirectory(initialPath?: string): Promise<string | null>;
  /** Compatibility for same-machine path operations. Stage a device File as content or use pickDirectory for a runtime path. */
  pathForFile(file: File): string | null;
  openLocalFile(path: string): Promise<void>;
  /** Select a local file in the system file manager; directory targets open in that manager. */
  showLocalFile(path: string, directory: boolean): Promise<void>;
  readonly files: {
    open(ref: import("./files.ts").FileRef): AsyncIterable<Uint8Array>;
    /** Open an image or stored audio/video. Aborting releases the temporary URL, reads and any file snapshot. */
    preview(source: PreviewSource, mediaType: string, signal: AbortSignal): Promise<{ url: string; size: number }>;
    /** A small derivative of a stored image; never resolves an external address. */
    thumbnail(content: ContentReader, ref: ContentRef, signal: AbortSignal): Promise<Blob>;
    /** Hold one PDF until aborted. One-based page requests have their own cancellation scope. */
    pdf(source: PreviewSource, signal: AbortSignal): Promise<{
      page(page: number, signal: AbortSignal): Promise<{ image: Blob; pages: number }>;
    }>;
    /** Save an existing file on desktop or request a browser download. The browser owns completion after handoff. */
    deliver(filename: string, source: PreviewSource, signal?: AbortSignal): Promise<"saved" | "cancelled" | "requested">;
    /** Save a generated stream on the current device. Web clients assemble it in memory. */
    save(filename: string, source: AsyncIterable<Uint8Array>): Promise<boolean>;
  };
}
const Application = createContext<RendererApplicationServices | null>(null);
export const RendererApplicationProvider = Application.Provider;
export function useRendererApplication(): RendererApplicationServices { return required(useContext(Application), "application"); }
