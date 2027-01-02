import { createContext, createElement, useContext, useMemo, type ReactNode } from "react";
import { RendererCatalogsProvider, RendererModelsProvider, RendererPreferencesProvider, RendererToolsProvider, useCardPresentationActive, type RendererCatalogs, type RendererObjectContext, type RendererResourceContext } from "@asterism-app/sdk/renderer";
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

const ObjectSessionContext = createContext<ReturnType<typeof useObjectSession> | null>(null);

/** Share one fixed observation across all resources in a view. */
export function useObjectSession(controller: SessionController, { ready, error, missing }: RendererResourceContext["view"]) {
  const records = controller.recordSnapshot();
  const session = useMemo<RendererObjectContext["session"]>(() => ({
    snapshot: () => records, subscribe: controller.subscribe,
    create: (contract, input, position, options) => contentCommand(options?.content,
      { kind: "resource", sessionId: controller.sessionId, resourceKind: contract.resource.kind, contractId: contract.id },
      contentScopeId => controller.execute({ type: "resource.create", sessionId: controller.sessionId, kind: contract.resource.kind, creation: reference(contract), input, position, contentScopeId })),
    refresh: controller.refresh,
  }), [controller, records]);
  const view = useMemo(() => ({ ready, error, missing }), [ready, error, missing]);
  return useMemo(() => ({ controller, session, view }), [controller, session, view]);
}

export function WorkbenchObjectProvider({ children }: { children: ReactNode }) {
  const { controller, ready } = useWorkbench();
  const { state } = useSession(controller);
  const value = useObjectSession(controller, { ready, error: state.readError, missing: state.missing });
  return createElement(ObjectSessionContext.Provider, { value },
    createElement(RendererCatalogProvider, { ready, children: createElement(ObjectHistoryProvider, { children }) }));
}

export function useObjectContext(object: WorkbenchObject) {
  const scope = useContext(ObjectSessionContext);
  if (!scope) throw new Error("An object view requires a workbench object provider.");
  return useSessionObjectContext(scope, object);
}

// Keep the command bound to its controller and object, outside the snapshot's closure scope.
function objectInvoke(controller: SessionController, id: string): RendererResourceContext["invoke"] {
  return (contract, input, options) => contentCommand(options?.content,
    { kind: "resource", sessionId: controller.sessionId, objectId: id, resourceKind: contract.resource.kind, contractId: contract.id },
    contentScopeId => controller.execute({ type: "resource.command", sessionId: controller.sessionId, objectId: id, command: resourceCall(contract, input), contentScopeId }));
}

export function useSessionObjectContext({ controller, view, session }: ReturnType<typeof useObjectSession>,
  { id, kind }: Pick<WorkbenchObject, "id" | "kind">) {
  const capabilities = useMemo(() => objectCapabilities(controller.sessionId, id, kind), [controller.sessionId, id, kind]);
  const invoke = useMemo(() => objectInvoke(controller, id), [controller, id]);
  const resource = useMemo<RendererResourceContext>(() => ({ ...capabilities, invoke, view }), [capabilities, invoke, view]);
  return { controller, resource, session };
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
