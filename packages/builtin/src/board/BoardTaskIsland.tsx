import { useCallback, useEffect, useRef, useState } from "react";
import { IslandPanel, useI18n, useRendererCalls, useRendererIsland, useRendererResourceNavigation, type RendererResourceOpenContext } from "@asterism-app/sdk/renderer";
import type { ResourceRef, UiText } from "@asterism-app/sdk/contracts";
import { Alert, AlertDescription } from "@asterism-app/ui/ui/alert";
import { Button } from "@asterism-app/ui/ui/button";
import { Spinner } from "@asterism-app/ui/ui/spinner";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { failureDisplay } from "@asterism-app/ui/error-display";
import { ResourceSource } from "@asterism-app/ui/reference-chip";
import { toast } from "sonner";
import { boardMessages as messages } from "../messages/board";
import { ReadBoardState, type BoardFullView } from "./contract";
import { boardItemLocation } from "./model";
import { TaskDetail } from "./TaskDetail";

export function BoardTaskIsland({
  resource,
  taskId,
  invoke,
  subscribe,
}: {
  resource: ResourceRef;
  taskId: string;
  invoke: RendererResourceOpenContext["invoke"];
  subscribe: RendererResourceOpenContext["subscribe"];
}) {
  const i18n = useI18n();
  const calls = useRendererCalls();
  const island = useRendererIsland();
  const navigation = useRendererResourceNavigation();
  const [full, setFull] = useState<BoardFullView | null>(null);
  const [error, setError] = useState<UiText | null>(null);
  const [version, setVersion] = useState(0);
  const loadedRef = useRef(false);

  const refresh = useCallback(() => { setVersion(value => value + 1); }, []);

  useEffect(() => subscribe(refresh), [subscribe, refresh]);

  useEffect(() => {
    const controller = new AbortController();
    void calls.invoke(ReadBoardState, {}, { object: resource, signal: controller.signal }).then(
      result => {
        if (controller.signal.aborted) return;
        loadedRef.current = true;
        setFull(result);
        setError(null);
      },
      failure => {
        if (controller.signal.aborted) return;
        const display = failureDisplay(failure, messages.failed);
        setError(display);
        if (loadedRef.current) toast.error(i18n.text(display));
      },
    );
    return () => controller.abort();
  }, [calls, resource, version, i18n]);

  if (!full) {
    const source = <ResourceSource resource={resource} />;
    return error
      ? <IslandPanel title={taskId} source={source}>
        <Alert variant="destructive"><AlertDescription className="flex flex-wrap items-center justify-between gap-2">
          {i18n.text(error)}
          <Button variant="outline" size="sm" onClick={refresh}>{i18n.text(commonMessages.retry)}</Button>
        </AlertDescription></Alert>
      </IslandPanel>
      : <IslandPanel title={taskId} source={source}>
        <p className="type-caption flex items-center gap-2" role="status"><Spinner />{i18n.text(commonMessages.loading)}</p>
      </IslandPanel>;
  }

  return <TaskDetail
    taskId={taskId}
    state={full.state}
    agents={full.agents}
    focus={false}
    resource={resource}
    invoke={invoke}
    onMutated={refresh}
    back={() => { void island.close(); }}
    onSelectTask={id => { void navigation.open(resource, boardItemLocation(id)); }}
  />;
}
