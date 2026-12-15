import type { Lifetime, WebSurface, WebSurfaceServices } from "@asterism-app/sdk/runtime";
import { unavailableWebSurfaces, type WebSurfaceClient } from "../../runtime/web-surfaces-client.ts";

/** Bind host WebSurfaceServices to one plugin's partition namespace and lifetime cleanup. */
export function bindWebSurfaces(
  client: WebSurfaceClient | null | undefined,
  pluginId: string,
  lifetime: Lifetime,
  checkAvailable: () => void,
): WebSurfaceServices {
  if (!client || !client.available) return unavailableWebSurfaces;
  const open = new Set<WebSurface>();
  lifetime.defer(async () => {
    const surfaces = [...open];
    open.clear();
    await Promise.allSettled(surfaces.map(surface => surface.close()));
  });

  return {
    get available(): boolean {
      return client.available && !lifetime.signal.aborted;
    },
    async create(options) {
      checkAvailable();
      const surface = await client.create(pluginId, options);
      open.add(surface);
      const stop = surface.onEvent(event => {
        if (event.kind === "closed") {
          open.delete(surface);
          stop();
        }
      });
      const rawClose = surface.close.bind(surface);
      return {
        ...surface,
        async close() {
          open.delete(surface);
          stop();
          await rawClose();
        },
      };
    },
    async clearPartition(partition) {
      checkAvailable();
      await client.clearPartition(pluginId, partition);
    },
    async partitionSize(partition) {
      checkAvailable();
      return client.partitionSize(pluginId, partition);
    },
  };
}
