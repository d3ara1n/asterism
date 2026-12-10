import { lazy, Suspense } from "react";
import { GitCompare } from "lucide-react";
import { IslandPanel, type RendererChannel, type RendererIsland } from "@asterism-app/sdk/renderer";
import type { ResourceRef } from "@asterism-app/sdk/contracts";
import { Spinner } from "@asterism-app/ui/ui/spinner";
import type { DirectoryWatchEvent } from "./contract";
import type { DirectoryDiffScope } from "./diff-hunks";
import { pathBasename } from "./open-file";

const DirectoryDiff = lazy(() => import("./DirectoryDiff"));

export interface OpenDirectoryDiffOptions {
  readonly resource: ResourceRef;
  readonly path: string;
  readonly island: RendererIsland;
  readonly openWatchChannel: () => RendererChannel<{ type: "refresh" }, DirectoryWatchEvent>;
  readonly scope?: DirectoryDiffScope;
  readonly origin?: HTMLElement;
  readonly focus?: boolean;
}

/** Open or focus the shared diff island for a file in a Directory resource. */
export function openDirectoryDiff({ resource, path, island, openWatchChannel, scope = "unstaged", origin, focus }: OpenDirectoryDiffOptions) {
  return island.open({
    key: `diff:${resource.sessionId}:${resource.id}:${path}`,
    label: pathBasename(path),
    description: path,
    icon: <GitCompare className="size-4" />,
    size: "content",
    origin,
    render: nav => <Suspense fallback={<IslandPanel title={path}><Spinner /></IslandPanel>}>
      <DirectoryDiff
        resource={resource}
        path={path}
        openWatchChannel={openWatchChannel}
        initialScope={(nav?.target as DirectoryDiffScope | undefined) ?? scope}
      />
    </Suspense>,
  }, { navigation: scope, focus });
}
