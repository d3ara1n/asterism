import { useCallback, useEffect, useRef, useState } from "react";
import { IslandPanel, useI18n, useRendererCalls, useRendererIsland, useRendererResourceNavigation, type RendererResourceOpenContext } from "@asterism-app/sdk/renderer";
import type { ResourceRef, UiText } from "@asterism-app/sdk/contracts";
import { Alert, AlertDescription, Button, Spinner, cn, commonMessages, failureDisplay, ResourceSource } from "@asterism-app/sdk/ui";
import { toast } from "sonner";
import { boardMessages as messages } from "../messages/board";
import { ReadBoardState, type BoardFullView } from "./contract";
import { boardItemLocation } from "./model";
import { TaskDetail } from "./TaskDetail";
import styles from "./task-detail.module.css";

import shared from "../shared/shared.module.css";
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
        if (loadedRef.current && failure?.code !== "unavailable" && failure?.code !== "not_found") {
          toast.error(i18n.text(display));
          return;
        }
        loadedRef.current = false;
        setFull(null);
        setError(display);
      },
    );
    return () => controller.abort();
  }, [calls, resource, version, i18n]);

  if (!full) {
    const source = <ResourceSource resource={resource} />;
    return error
      ? <IslandPanel title={taskId} source={source}>
        <Alert variant="destructive"><AlertDescription className={styles.islandErrorDescription}>
          {i18n.text(error)}
          <Button variant="outline" size="sm" onClick={refresh}>{i18n.text(commonMessages.retry)}</Button>
        </AlertDescription></Alert>
      </IslandPanel>
      : <IslandPanel title={taskId} source={source}>
        <p className={cn("type-caption", shared.row)} role="status"><Spinner />{i18n.text(commonMessages.loading)}</p>
      </IslandPanel>;
  }

  return <TaskDetail
    isIsland
    taskId={taskId}
    state={full.state}
    recipients={full.recipients}
    focus={false}
    resource={resource}
    invoke={invoke}
    onMutated={refresh}
    back={() => { void island.close(); }}
    onSelectTask={id => { void navigation.open(resource, boardItemLocation(id)); }}
  />;
}
