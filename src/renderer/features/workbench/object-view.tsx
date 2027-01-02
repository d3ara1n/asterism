import { isProjectionCardRenderer, RendererObjectProvider, type CardPanelView, type RendererObjectContext } from "@asterism-app/sdk/renderer";
import { pluginOf } from "@asterism-app/sdk/contracts";
import { createContext, useContext, useMemo, type ReactNode } from "react";

import type { WorkbenchObject } from "@asterism-app/runtime/shared/workbench";
import { SessionObjectServices, useObjectContext } from "../../modules/object-context";
import { SlotBoundary } from "../../modules/SlotBoundary";
import { JsonView, useModuleViews } from "../../modules/views";
import { useI18n } from "../../shared/i18n";
import { fallbackCardAppearance } from "./sizing";
import { PluginIslandProvider } from "../plugins/scope";

const SlotContext = createContext<RendererObjectContext | null>(null);
const ObjectViewContext = createContext<ReturnType<typeof useResolvedView> | null>(null);

/** Only mounted standard slots follow the object observation. Their children stay tied to the projection. */
function ProjectionSlot({ children }: { children: ReactNode }) {
  const context = useContext(SlotContext);
  return <RendererObjectProvider value={context}>{children}</RendererObjectProvider>;
}

function useResolvedView(object: WorkbenchObject, { controller, context }: ReturnType<typeof useObjectContext>) {
  const i18n = useI18n();
  const registry = useModuleViews();
  const { presentation } = object;
  const renderer = registry.cardRenderer(presentation);
  // A custom resolver can use the observation to choose its geometry, slots or fallback.
  const projectionOnly = !!renderer && isProjectionCardRenderer(renderer);
  const resolveContext = renderer && !projectionOnly ? context : undefined;
  const view = useMemo(() => renderer?.resolve(presentation.data, resolveContext) ?? {
    ...fallbackCardAppearance,
    body: <div className="min-h-0 flex-1 select-text overflow-auto p-3"><JsonView scrollable={false} value={presentation.data} /></div>,
    header: undefined,
    panels: undefined,
  }, [renderer, presentation, resolveContext]);
  return useMemo(() => {
    const descriptor = registry.resource(object.kind);
    const bind = (node: ReactNode) => <SessionObjectServices controller={controller} object={object}>
      <PluginIslandProvider pluginId={pluginOf(object.presentation.contract.id) ?? "unknown"} ownerObjectId={object.id}>
        {projectionOnly ? <ProjectionSlot>{node}</ProjectionSlot> : node}
      </PluginIslandProvider>
    </SessionObjectServices>;
    const panels: CardPanelView[] | undefined = view.panels?.map(panel => ({ ...panel, body: <SlotBoundary>{bind(panel.body)}</SlotBoundary> }));
    return {
      view, icon: descriptor.icon, kind: i18n.text(descriptor.label),
      body: <SlotBoundary key={JSON.stringify(object.presentation.contract)}>{bind(view.body)}</SlotBoundary>,
      panels,
      header: view.header == null ? null : <SlotBoundary fallback={null}>{bind(view.header)}</SlotBoundary>,
    };
  }, [registry, object, controller, projectionOnly, view, i18n]);
}

/** Keep the shell and its panel descriptors independent of a standard card's changing session. */
export function ObjectViewProvider({ object, children }: { object: WorkbenchObject; children: ReactNode }) {
  const binding = useObjectContext(object);
  const view = useResolvedView(object, binding);
  return <ObjectViewContext.Provider value={view}>
    <SlotContext.Provider value={binding.context}>{children}</SlotContext.Provider>
  </ObjectViewContext.Provider>;
}

export function useObjectView() {
  const view = useContext(ObjectViewContext);
  if (!view) throw new Error("An object view requires an object view provider.");
  return view;
}
