import { Suspense, type ComponentType } from "react";
import { IslandPanel, type RendererResourceOpenContext, type RendererResourceOpener } from "@asterism-app/sdk/renderer";
import type { ResourceRef } from "@asterism-app/sdk/contracts";
import { Spinner } from "@asterism-app/ui/ui/spinner";
import { FileText } from "lucide-react";

/** Concise trailing segment for navigation labels; full paths remain in descriptions and panel headers. */
export function pathBasename(path: string): string {
  const normalized = path.replaceAll("\\", "/").replace(/\/+$/u, "");
  return normalized.split("/").filter(Boolean).at(-1) ?? (path || ".");
}

/** File resources choose their viewer; every entry shares island identity and close coordination. */
export function fileOpener<Navigation>(
  FileView: ComponentType<{
    resource: ResourceRef;
    path: string;
    navigation?: Navigation;
    openChannel?: RendererResourceOpenContext["openChannel"];
  }>,
  navigationTarget?: (fragment: string | undefined) => Navigation | undefined,
): RendererResourceOpener {
  return (path, { resource, island, origin, fragment, focus, openChannel }) => {
    if (!path) return false;
    return island.open({
      key: `file:${resource.sessionId}:${resource.id}:${path}`, label: pathBasename(path), description: path,
      icon: <FileText className="size-4" />, size: "content", origin,
      render: navigation => <Suspense fallback={<IslandPanel title={path}><Spinner /></IslandPanel>}>
        <FileView key={path} resource={resource} path={path} navigation={navigation?.target as Navigation | undefined} openChannel={openChannel} />
      </Suspense>,
    }, { navigation: navigationTarget?.(fragment), focus });
  };
}
