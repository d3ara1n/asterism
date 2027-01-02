import { createContext, createElement, useContext, useMemo, type ReactNode } from "react";
import { RendererCatalogsProvider, RendererModelsProvider, RendererPreferencesProvider, RendererToolsProvider, useCardPresentationActive, type RendererCatalogs, type RendererObjectContext } from "@asterism-app/sdk/renderer";
import { pluginOf, resourceCall, reference, LanguageModelCatalog, ShellProfilesCatalog } from "@asterism-app/sdk/contracts";
import { catalogLanguageModels } from "@asterism-app/runtime/shared/configuration";
import type { WorkbenchObject } from "@asterism-app/runtime/shared/workbench";
import { useWorkbench } from "../features/workbench/context";
import type { SessionController } from "../features/session/controller";
import { useObjectLive, useSession } from "../features/session/state";
import { ObjectHistoryProvider } from "../features/session/ContinueDialog";
import { useConfiguration } from "../features/configuration/state";
import { resolveToolView, toolIcon, toolLabel, toolPreparation } from "../features/conversation/tool-views";
import { useModuleViews } from "./views";
import { pluginPreferences } from "../features/creation/preferences";
import { contentCommand } from "../features/creation/content";
import { objectCapabilities } from "./object-capabilities";

export function RendererCatalogProvider({ ready, children }: { ready: boolean; children: ReactNode }) {
  const configuration = useConfiguration(ready);
  const value = useMemo<RendererCatalogs>(() => ({
    error: configuration.readError,
    get(contract) {
      const { snapshot } = configuration;
      const raw = Object.is(contract, LanguageModelCatalog) && snapshot
        ? { languageModelProviders: snapshot.languageModelProviders, languageModels: catalogLanguageModels(snapshot, "all") }
        : Object.is(contract, ShellProfilesCatalog) ? snapshot?.shell : null;
      const parsed = contract.schema.safeParse(raw);
      return parsed.success ? parsed.data : null;
    },
  }), [configuration.readError, configuration.snapshot]);
  return createElement(RendererCatalogsProvider, { value }, children);
}

type ObjectSession = {
  controller: SessionController;
  records: ReturnType<SessionController["recordSnapshot"]>;
  view: RendererObjectContext["view"];
};
const ObjectSessionContext = createContext<ObjectSession | null>(null);

/** Share one observation across the canvas. Layout and presentation updates keep the record snapshot intact. */
export function WorkbenchObjectProvider({ children }: { children: ReactNode }) {
  const { controller, ready } = useWorkbench();
  const { state } = useSession(controller);
  const records = controller.recordSnapshot();
  const session = useMemo(() => ({
    controller, records, view: { ready, error: state.readError, missing: state.missing },
  }), [controller, records, ready, state.readError, state.missing]);
  return createElement(ObjectSessionContext.Provider, { value: session },
    createElement(RendererCatalogProvider, { ready, children: createElement(ObjectHistoryProvider, { children }) }));
}

/** The host supplies coordinated session views and object capabilities to SDK cards without exposing controllers or physical nodes. */
export function useObjectContext(object: WorkbenchObject) {
  const session = useContext(ObjectSessionContext);
  if (!session) throw new Error("An object view requires a workbench object provider.");
  const { controller, view, records } = session;
  const context = useSessionObjectContext(controller, object, view, records);
  return { controller, context };
}

// Keep the command bound to its controller and object, outside the snapshot's closure scope.
function objectInvoke(controller: SessionController, id: string): RendererObjectContext["invoke"] {
  return (contract, input, options) => contentCommand(options?.content,
    { kind: "resource", sessionId: controller.sessionId, objectId: id, resourceKind: contract.resource.kind, contractId: contract.id },
    contentScopeId => controller.execute({ type: "resource.command", sessionId: controller.sessionId, objectId: id, command: resourceCall(contract, input), contentScopeId }));
}

export function useSessionObjectContext(controller: SessionController, object: Pick<WorkbenchObject, "id" | "kind">,
  { ready, error, missing }: RendererObjectContext["view"], records = controller.recordSnapshot()): RendererObjectContext {
  const { id, kind } = object;
  // Build identity-only capabilities outside this hook's closure scope: retained drafts and clients may outlive the view.
  const capabilities = useMemo(() => objectCapabilities(controller.sessionId, id, kind), [controller.sessionId, id, kind]);
  const invoke = useMemo(() => objectInvoke(controller, id), [controller, id]);
  const view = useMemo(() => ({ ready, error, missing }), [ready, error, missing]);
  return useMemo<RendererObjectContext>(() => ({
    ...capabilities, invoke, view,
    session: {
      snapshot: () => records, subscribe: controller.subscribe,
      create: (contract, input, position, options) => contentCommand(options?.content,
        { kind: "resource", sessionId: controller.sessionId, resourceKind: contract.resource.kind, contractId: contract.id },
        contentScopeId => controller.execute({ type: "resource.create", sessionId: controller.sessionId, kind: contract.resource.kind, creation: reference(contract), input, position, contentScopeId })),
      refresh: controller.refresh,
    },
  }), [capabilities, invoke, view, controller, records]);
}

export function SessionObjectServices({ controller, object, children }: {
  controller: SessionController; object: WorkbenchObject; children: ReactNode;
}) {
  const presenting = useCardPresentationActive();
  const live = useObjectLive(controller, object.id, presenting);
  const registry = useModuleViews();
  // Subscribe only to this object's live blocks: its model context retains its identity while other objects generate.
  const models = useMemo(() => ({ blocks: live }), [live]);
  const tools = useMemo(() => ({ resolve: (props: Parameters<typeof resolveToolView>[0]) => resolveToolView(props, registry), preparation: toolPreparation,
    label: (name: string, implementation: string | null) => toolLabel(name, implementation, registry),
    icon: (name: string, implementation: string | null) => toolIcon(name, implementation, registry) }), [registry]);
  const preferences = useMemo(() => pluginPreferences(pluginOf(object.kind) ?? "unknown"), [object.kind]);
  return createElement(RendererModelsProvider, { value: models }, createElement(RendererToolsProvider, { value: tools },
    createElement(RendererPreferencesProvider, { value: preferences }, children)));
}
