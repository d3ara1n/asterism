import { RendererNavigationProvider } from "@asterism-app/sdk/renderer";
import { SquareArrowLeftEnter, X } from "lucide-react";
import { memo, useEffect, useMemo, type ReactNode } from "react";

import { objectIslandId, type WorkbenchObject } from "@asterism-app/runtime/shared/workbench";
import { objectsMessages } from "../../messages/objects";
import { WorkbenchObjectProvider } from "../../modules/object-context";
import { useI18n } from "../../shared/i18n";
import { IslandMenu } from "../../shared/weave/IslandMenu";
import type { IslandSpec } from "../../shared/weave/Weave";
import { useIsland } from "../../shared/weave/Weave";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { useWorkbench, WorkbenchScope, type WorkbenchStore } from "./context";
import { ObjectViewProvider, useObjectView } from "./object-view";
import { ObjectSurface } from "./ObjectSurface";

/** Shares the screen by default; size presets scale its 720px medium width. */
const objectIslandWidth = { min: 480, grow: 1.5 };

/**
 * Object island: one per object, holding the same object view as its card. While it is open, the card shows a notice instead of the content,
 * so the content mounts once. Its identity is derived from the object, so opening the object again locates this island.
 */
export function objectIslandSpec({ store, sessionId, object, icon, origin, onHome }: {
  store: WorkbenchStore; sessionId: string; object: Pick<WorkbenchObject, "id" | "title">; icon?: ReactNode; origin: HTMLElement | null; onHome: () => void;
}): IslandSpec {
  return {
    key: objectIslandId(object.id), label: object.title, icon, width: objectIslandWidth, origin,
    restore: { kind: "object", objectId: object.id },
    render: () => <ObjectIsland store={store} sessionId={sessionId} objectId={object.id} onHome={onHome} />,
  };
}

/** The island renders outside the workbench subtree; WorkbenchScope binds it to its session's environment. */
function ObjectIsland({ store, sessionId, objectId, onHome }: { store: WorkbenchStore; sessionId: string; objectId: string; onHome: () => void }) {
  const navigation = useMemo(() => ({ home: onHome }), [onHome]);
  return <div className="h-full overflow-hidden">
    <WorkbenchScope store={store} sessionId={sessionId}>
      <RendererNavigationProvider value={navigation}><IslandContent objectId={objectId} /></RendererNavigationProvider>
    </WorkbenchScope>
  </div>;
}

function IslandContent({ objectId }: { objectId: string }) {
  const { session, islands } = useWorkbench();
  const object = session.objects.find(item => item.id === objectId && !item.retiring);
  // The workbench closes islands whose content left the projection; render nothing in the meantime.
  return object ? <WorkbenchObjectProvider>
    <ObjectViewProvider object={object}>
      <IslandObject object={object} canvasVisible={islands.canvasVisible} />
    </ObjectViewProvider>
  </WorkbenchObjectProvider> : null;
}

const IslandObject = memo(function IslandObject({ object, canvasVisible }: { object: WorkbenchObject; canvasVisible: boolean }) {
  const i18n = useI18n();
  const island = useIsland();
  const content = useObjectView();
  useEffect(() => {
    island.setMeta({ label: object.title, icon: content.icon });
  }, [island, object.title, content.icon]);
  return <IslandMenu>{(menuTrigger, renderHeader) => <ObjectSurface renderHeader={renderHeader} icon={content.icon} kind={content.kind} title={object.title} header={content.header} panels={content.panels}
    controls={<>
      {menuTrigger}
      <IconButton label={i18n.text(canvasVisible ? objectsMessages.returnToCard : objectsMessages.closeIsland)} onClick={() => { void island.close(); }}>
        {canvasVisible ? <SquareArrowLeftEnter /> : <X />}
      </IconButton>
    </>}>
    {content.body}
  </ObjectSurface>}</IslandMenu>;
});
