import type { Json } from "@asterism-app/sdk/contracts";
import type { RendererPreferences } from "@asterism-app/sdk/renderer";
import { host } from "../../host";

/**
 * Renderer cache of the controlled preferences container: desktop pages also receive writes in host processing order.
 * Host routing memory, sidebar navigation memory, Home catalog view memory, and plugin preferences share one container, with ownership distinguished by key prefixes.
 */
let cache: Record<string, Json> = {};
let loaded: Promise<void> | null = null;

export function loadPreferences(): Promise<void> {
  if (!loaded) {
    host.preferences.onChanged?.(applyPreference);
    loaded = host.preferences.read().then(value => { cache = { ...value }; }).catch(() => {});
  }
  return loaded;
}
export function readPreference(key: string): Json | null {
  return Object.hasOwn(cache, key) ? cache[key]! : null;
}
function applyPreference(key: string, value: Json | null) {
  if (value === null) delete cache[key]; else cache[key] = value;
}
export function writePreference(key: string, value: Json | null): void {
  applyPreference(key, value);
  void host.preferences.write(key, value).then(saved => {
    if (!saved) console.error("UI preference could not be saved.", key);
  });
}

/** Plugin preferences facade: keys are restricted to `plugin/<pluginId>/`; reads validate against the caller's schema, treating invalid values as unset. */
export function pluginPreferences(pluginId: string): RendererPreferences {
  const scoped = (key: string) => `plugin/${pluginId}/${key}`;
  return {
    get(key, schema) {
      const parsed = schema.safeParse(readPreference(scoped(key)));
      return parsed.success ? parsed.data : null;
    },
    set(key, value) { writePreference(scoped(key), value); },
  };
}
