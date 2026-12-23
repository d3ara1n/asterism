import { MarkdownStandaloneContext } from "@asterism-app/ui/markdown";
import type { ReactNode } from "react";
import type { ResourceRef } from "@asterism-app/sdk/contracts";
import type { DynamicIslandEntry, DynamicIslandStatus, RendererObjectContext } from "@asterism-app/sdk/renderer";
import type { WorkbenchObject } from "@asterism-app/runtime/shared/workbench";
import { RendererCatalogProvider, SessionObjectServices, useSessionObjectContext } from "../../modules/object-context";
import { SlotBoundary } from "../../modules/SlotBoundary";
import { useModuleViews } from "../../modules/views";
import { PluginCallScope } from "../plugins/scope";
import { sessionController } from "../session/registry";
import { useSession } from "../session/state";
import { useI18n } from "../../shared/i18n";

type Props = DynamicIslandStatus & { resource: ResourceRef; expanded: boolean; fallback: ReactNode };

export function SelectedResource(props: Props) {
  const entry = useModuleViews().resource(props.resource.kind).dynamicIsland;
  // An idle pin needs no live projection until explicitly expanded.
  if (!entry || (!props.expanded && !props.working && !props.notice)) return props.fallback;
  return <SelectedSession {...props} entry={entry} />;
}

function SelectedSession({ resource, expanded, fallback, entry, working, notice, openMain }: Props & { entry: DynamicIslandEntry }) {
  const i18n = useI18n();
  const controller = sessionController(resource.sessionId);
  const { state, snapshot } = useSession(controller);
  const context = useSessionObjectContext(controller, resource, {
    ready: state.status === "ready", error: state.readError, missing: state.missing,
  });
  const object = snapshot?.workbench.objects.find(item => item.id === resource.id);
  if (state.readError) return <p role="alert" className="type-caption text-destructive wrap-anywhere">{i18n.text(state.readError)}</p>;
  if (!context.view.ready || !object || object.retiring || object.kind !== resource.kind) return fallback;

  return <RendererCatalogProvider ready>
    <SessionObjectServices controller={controller} object={object}>
      <SlotBoundary key={JSON.stringify([resource.sessionId, resource.id, expanded])}>
        <PluginCallScope>
          <EntryView entry={entry} object={object} context={context} status={{ working, notice, openMain }}
            expanded={expanded} fallback={fallback} />
        </PluginCallScope>
      </SlotBoundary>
    </SessionObjectServices>
  </RendererCatalogProvider>;
}

function EntryView({ entry, object, context, status, expanded, fallback }: {
  entry: DynamicIslandEntry; object: WorkbenchObject; context: RendererObjectContext;
  status: DynamicIslandStatus; expanded: boolean; fallback: ReactNode;
}) {
  const views = entry.resolve(object.presentation, context, status);
  return <MarkdownStandaloneContext value>
    {(expanded ? views?.expanded : views?.compact) ?? fallback}
  </MarkdownStandaloneContext>;
}
