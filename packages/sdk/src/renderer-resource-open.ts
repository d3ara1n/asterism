import type { ActionContract } from "./commands.ts";
import type { ChannelContract, ChannelValue } from "./channels.ts";
import type { UiText } from "./i18n.ts";
import type { Json } from "./json.ts";
import type { RendererApplicationServices } from "./renderer-services.ts";
import type { ResourceRef } from "./workspace.ts";
import type { RendererCalls } from "./renderer-calls.ts";
import type { RendererInputOptions } from "./renderer-content.ts";
import type { RendererIsland } from "./renderer-island.ts";
import type { RendererChannel, RendererReceipt } from "./renderer.ts";

import { createContext, useContext, type ReactNode } from "react";
export interface RendererResourceOpenOptions {
  readonly origin?: HTMLElement | null;
  /** A decoded URL fragment for in-app navigation, separate from the resource location. */
  readonly fragment?: string;
  /** Whether to focus and reveal the opened destination (default true). False opens an island in the background. */
  readonly focus?: boolean;
}

/** The resource interprets location and chooses its operation or view. Islands belong to the target plugin. */
export interface RendererResourceOpenContext extends RendererResourceOpenOptions {
  readonly resource: ResourceRef;
  readonly calls: RendererCalls;
  /** Current execution-path content of the target resource. */
  readonly content: import("./content-runtime.ts").ContentReader;
  readonly island: RendererIsland;
  /** Invoke a typed action directly on this resource without leaving the island context. */
  invoke<I, O extends Json>(contract: ActionContract<I, O>, input: NoInfer<I> & Json, options?: RendererInputOptions): Promise<RendererReceipt>;
  /** Open a duplex channel scoped to this resource, independent of canvas card mounting. */
  openChannel<Up extends ChannelValue, Down extends ChannelValue>(contract: ChannelContract<Up, Down>): RendererChannel<Up, Down>;
  /** Locate and reveal the resource's own card (expanding it if collapsed) or object island in the workbench. */
  locate(options?: { readonly focus?: boolean }): Promise<boolean>;
  /** Subscribe to workbench projection or timeline cursor changes for this resource, independent of canvas card mounting. */
  subscribe(listener: () => void): () => void;
}

export type RendererResourceOpener = (location: string, context: RendererResourceOpenContext) => boolean | Promise<boolean>;

/** A user-invoked location action. IDs are stable within a resource type; "open" is the host's in-app action. */
export interface RendererResourceLocationAction {
  readonly id: string;
  readonly label: UiText;
  readonly icon: ReactNode;
  run(options?: RendererResourceOpenOptions): void | boolean | Promise<void | boolean>;
}

/** Resources declare available actions; each action resolves its target when invoked. */
export type RendererResourceLocationActions = (location: string, context: {
  readonly resource: ResourceRef;
  readonly calls: RendererCalls;
  readonly application: RendererApplicationServices;
}) => readonly RendererResourceLocationAction[];

/** Current identity and title of a present resource; kind selects its presentation through useRendererResources. */
export interface RendererResourceIdentity { readonly ref: ResourceRef; readonly title: string }

export interface RendererResourceNavigation {
  /** Read a bounded image thumbnail from a location file. Null means the location has no file. */
  thumbnail(resource: Pick<ResourceRef, "sessionId" | "id">, location: string, signal: AbortSignal): Promise<Blob | null>;
  /** Read the resource's current identity and title at call time; null when the session or resource is absent. Other failures reject. */
  resolve(resource: Pick<ResourceRef, "sessionId" | "id">): Promise<RendererResourceIdentity | null>;
  /**
   * Resolve current presence and available location actions. The host supplies "open" for the empty location (and both "open" and "locate"
   * when an empty location carries a URL fragment and the resource registers an opener) and for non-empty locations when the resource has an opener;
   * resource actions retain their declared IDs. Lookup failures reject; action execution reports failures through the host.
   */
  actions(resource: Pick<ResourceRef, "sessionId" | "id">, location: string, options?: Pick<RendererResourceOpenOptions, "fragment">): Promise<readonly RendererResourceLocationAction[]>;
  /**
   * Resolve current presence without model-request authorization. An empty location without a fragment locates the resource;
   * non-empty locations and empty locations carrying a fragment delegate to the resource's opener (falling back to locate if the opener returns false for an empty location).
   * Failures are shown by the host; an unsupported or cancelled open returns false.
   */
  open(resource: Pick<ResourceRef, "sessionId" | "id">, location: string, options?: RendererResourceOpenOptions): Promise<boolean>;
  /**
   * Show the resource's card or object island in the workbench displaying its session: an already-open island is focused, an unmounted canvas opens an object island,
   * and a hidden canvas card is shown, framed, and selected. Returns false when the resource is absent or no workbench displays its session; failures are shown by the host.
   */
  locate(resource: Pick<ResourceRef, "sessionId" | "id">): Promise<boolean>;
}

const Navigation = createContext<RendererResourceNavigation | null>(null);
export const RendererResourceNavigationProvider = Navigation.Provider;

/** Available in plugin cards, settings, Home entries, and islands. */
export function useRendererResourceNavigation(): RendererResourceNavigation {
  const navigation = useContext(Navigation);
  if (!navigation) throw new Error("Resource navigation must be provided by the host.");
  return navigation;
}
