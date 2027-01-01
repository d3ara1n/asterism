import type { CardPanelView } from "@asterism-app/sdk/renderer";
import { pluginOf } from "@asterism-app/sdk/contracts";
import { useMemo, type ReactNode } from "react";

import type { WorkbenchObject } from "@asterism-app/runtime/shared/workbench";
import { SessionObjectServices, useObjectContext } from "../../modules/object-context";
import { SlotBoundary } from "../../modules/SlotBoundary";
import { JsonView, useModuleViews } from "../../modules/views";
import { useI18n } from "../../shared/i18n";
import { fallbackCardAppearance } from "./sizing";
import { PluginIslandProvider } from "../plugins/scope";

/**
 * Resolved object content view: body, auxiliary panels, and the title bar contribution are all bound to object capabilities and isolated by error boundaries.
 * Cards and object islands share this resolution; the caller chooses which container mounts the content.
 */
export function useObjectView(object: WorkbenchObject) {
  const i18n = useI18n();
  const registry = useModuleViews();
  const { controller, context } = useObjectContext(object);
  return useMemo(() => {
    const descriptor = registry.resource(object.kind);
    const view = registry.card(object.presentation, context) ?? {
      ...fallbackCardAppearance,
      body: <div className="min-h-0 flex-1 select-text overflow-auto p-3"><JsonView scrollable={false} value={object.presentation.data} /></div>,
      header: undefined,
      panels: undefined,
    };
    const bind = (node: ReactNode) => <SessionObjectServices controller={controller} object={object}>
      <PluginIslandProvider pluginId={pluginOf(object.presentation.contract.id) ?? "unknown"} ownerObjectId={object.id}>
        {node}
      </PluginIslandProvider>
    </SessionObjectServices>;
    const panels: CardPanelView[] | undefined = view.panels?.map(panel => ({ ...panel, body: <SlotBoundary>{bind(panel.body)}</SlotBoundary> }));
    return {
      view, icon: descriptor.icon, kind: i18n.text(descriptor.label),
      body: <SlotBoundary key={JSON.stringify(object.presentation.contract)}>{bind(view.body)}</SlotBoundary>,
      panels,
      header: view.header == null ? null : <SlotBoundary fallback={null}>{bind(view.header)}</SlotBoundary>,
    };
  }, [registry, object, controller, context, i18n]);
}
